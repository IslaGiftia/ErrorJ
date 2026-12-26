import json
import unittest

import app
from errorjiang_agent.brain import (
    EXPENSE_CLAIM_RETRY_PROMPT,
    SYSTEM_PROMPT,
    AgentBrain,
    expense_request_hint,
    expense_success_claim,
)


class ScriptedDeepSeek:
    def __init__(self, replies):
        self.replies = list(replies)
        self.seen = []

    def chat(self, messages, tools):
        self.seen.append([dict(message) for message in messages])
        return self.replies.pop(0)


class ScriptedErrorJ:
    def __init__(self, results=None):
        self.calls = []
        self.results = (
            list(results)
            if results is not None
            else [{"ok": True, "expense_id": 1, "event": {"id": 6}}]
        )

    def tool(self, name, arguments):
        self.calls.append((name, arguments))
        if len(self.results) > 1:
            return self.results.pop(0)
        return self.results[0]


def expense_call(call_id="call-1", amount_cents=1600, note="奶茶"):
    return {
        "id": call_id,
        "type": "function",
        "function": {
            "name": "errorjiang_aa_expense_add",
            "arguments": json.dumps({"amount_cents": amount_cents, "note": note}),
        },
    }


class BookkeepingGuardTests(unittest.TestCase):
    def make_brain(self, replies, results=None):
        deepseek = ScriptedDeepSeek(replies)
        errorjiang = ScriptedErrorJ(results)
        brain = AgentBrain(deepseek, errorjiang, lambda arguments, context: {})
        return brain, deepseek, errorjiang

    def test_claim_without_tool_call_retries_until_expense_tool_succeeds(self):
        brain, deepseek, errorjiang = self.make_brain(
            [
                {"role": "assistant", "content": "奶茶16记上了"},
                {"role": "assistant", "content": None, "tool_calls": [expense_call()]},
                {"role": "assistant", "content": "奶茶16记上了，两人各8块"},
            ]
        )
        reply = brain.reply("买奶茶，16", [], {"tools_enabled": "1"})
        self.assertIn("记上了", reply)
        self.assertEqual(
            errorjiang.calls,
            [("aa.expense.add", {"amount_cents": 1600, "note": "奶茶"})],
        )
        self.assertEqual(len(deepseek.seen), 3)
        retry_context = deepseek.seen[1]
        self.assertTrue(
            any(
                message.get("role") == "system"
                and "记账核对" in str(message.get("content") or "")
                for message in retry_context
            )
        )
        self.assertIn("记账核对", EXPENSE_CLAIM_RETRY_PROMPT)

    def test_repeated_claims_without_tool_end_with_honest_failure(self):
        claims = [
            {"role": "assistant", "content": "奶茶16记上了"} for _ in range(3)
        ]
        brain, deepseek, errorjiang = self.make_brain(claims)
        reply = brain.reply("买奶茶，16", [], {"tools_enabled": "1"})
        self.assertIn("没记上", reply)
        self.assertNotIn("记上了", reply)
        self.assertEqual(errorjiang.calls, [])
        self.assertEqual(len(deepseek.seen), 3)

    def test_failed_expense_tool_result_does_not_count_as_recorded(self):
        brain, deepseek, errorjiang = self.make_brain(
            [
                {"role": "assistant", "content": None, "tool_calls": [expense_call()]},
                {"role": "assistant", "content": "记上了"},
                {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [expense_call("call-2")],
                },
                {"role": "assistant", "content": "记上了，这回真成了"},
            ],
            results=[
                {"error": "账目「圣诞西安行」已标记平账"},
                {"ok": True, "expense_id": 9, "event": {"id": 6}},
            ],
        )
        reply = brain.reply("买奶茶，16", [], {"tools_enabled": "1"})
        self.assertIn("真成了", reply)
        self.assertEqual(len(errorjiang.calls), 2)
        self.assertEqual(len(deepseek.seen), 4)

    def test_truthful_failure_reply_is_not_rewritten(self):
        brain, deepseek, errorjiang = self.make_brain(
            [{"role": "assistant", "content": "这笔没记上，你还没说金额。"}]
        )
        reply = brain.reply("帮我记账", [], {"tools_enabled": "1"})
        self.assertIn("没记上", reply)
        self.assertEqual(len(deepseek.seen), 1)
        self.assertEqual(errorjiang.calls, [])

    def test_expense_success_claim_ignores_negated_phrases(self):
        for text in (
            "记上了",
            "记到“圣诞西安行”里了",
            "已记，两人各8块",
            "记账成功",
            "我记下了",
            "记好了",
            "奶茶也加上了",
            "搞定了",
        ):
            self.assertTrue(expense_success_claim(text), text)
        for text in (
            "没记上",
            "还没有记上",
            "记不上",
            "记错账了",
            "无法记入",
            "记住了",
            "没成功记上",
            "没有成功记上",
        ):
            self.assertFalse(expense_success_claim(text), text)

    def test_expense_request_hint_detects_requests_only(self):
        positives = (
            "买奶茶，16",
            "炒菜164",
            "饮料10块",
            "我定酒店271元",
            "星星付款烤肉228元",
            "记账 晚饭30",
            "垫付了50",
        )
        negatives = (
            "刚才奶茶16记上了吗？",
            "我记一下周四3点开会",
            "记住，2026年12月26日是我生日",
            "今天几号",
            "查一下圣诞西安行花了多少",
        )
        for text in positives:
            self.assertTrue(expense_request_hint(text), text)
        for text in negatives:
            self.assertFalse(expense_request_hint(text), text)

    def test_status_question_does_not_trigger_expense_retry(self):
        brain, deepseek, errorjiang = self.make_brain(
            [{"role": "assistant", "content": "奶茶16记上了，两人各8块"}]
        )
        reply = brain.reply("刚才奶茶16记上了吗？", [], {"tools_enabled": "1"})
        self.assertIn("记上了", reply)
        self.assertEqual(len(deepseek.seen), 1)
        self.assertEqual(errorjiang.calls, [])

    def test_numeric_non_expense_chat_is_not_rewritten(self):
        cases = (
            ("记住，2026年12月26日是我生日", "记到小本本上了"),
            ("我记一下周四3点开会", "记到日历里了"),
        )
        for user_text, answer in cases:
            brain, deepseek, errorjiang = self.make_brain(
                [{"role": "assistant", "content": answer}]
            )
            reply = brain.reply(user_text, [], {"tools_enabled": "1"})
            self.assertIn(answer[:3], reply)
            self.assertEqual(len(deepseek.seen), 1, user_text)
            self.assertEqual(errorjiang.calls, [], user_text)

    def test_tools_disabled_does_not_force_retry(self):
        brain, deepseek, errorjiang = self.make_brain(
            [{"role": "assistant", "content": "奶茶16记上了"}]
        )
        reply = brain.reply("买奶茶，16", [], {"tools_enabled": "0"})
        self.assertIn("记上了", reply)
        self.assertEqual(len(deepseek.seen), 1)
        self.assertEqual(errorjiang.calls, [])

    def test_retry_gets_extra_tool_budget(self):
        empty_list_call = {
            "id": "list-1",
            "type": "function",
            "function": {"name": "errorjiang_aa_events_list", "arguments": "{}"},
        }
        get_call = {
            "id": "get-1",
            "type": "function",
            "function": {
                "name": "errorjiang_aa_event_get",
                "arguments": json.dumps({"event_id": 6}),
            },
        }
        list_call_2 = {
            "id": "list-2",
            "type": "function",
            "function": {"name": "errorjiang_aa_events_list", "arguments": "{}"},
        }
        brain, deepseek, errorjiang = self.make_brain(
            [
                {"role": "assistant", "content": None, "tool_calls": [empty_list_call]},
                {"role": "assistant", "content": None, "tool_calls": [get_call]},
                {"role": "assistant", "content": None, "tool_calls": [list_call_2]},
                {"role": "assistant", "content": "奶茶16记上了"},
                {"role": "assistant", "content": None, "tool_calls": [expense_call()]},
                {"role": "assistant", "content": "记上了，这回真成了"},
            ]
        )
        reply = brain.reply("买奶茶，16", [], {"tools_enabled": "1"})
        self.assertIn("真成了", reply)
        self.assertEqual(len(deepseek.seen), 6)
        self.assertEqual(errorjiang.calls[-1][0], "aa.expense.add")

    def test_prompt_requires_successful_tool_result_before_claiming(self):
        self.assertIn("ok=true", SYSTEM_PROMPT)
        self.assertIn("绝不能说记上了", SYSTEM_PROMPT)

    def test_global_focus_outline_no_longer_targets_form_inputs(self):
        fonts = (app.STATIC_DIR / "fonts.css").read_text(encoding="utf-8")
        start = fonts.index(":root :is(")
        end = fonts.index("):focus-visible {", start)
        selector = fonts[start:end]
        for tag in ("input", "select", "textarea"):
            self.assertNotIn(tag, selector)
        start_css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertNotIn(".ls-form-field input:focus-visible", start_css)
        sidebar_css = (app.STATIC_DIR / "site" / "sidebar.css").read_text(
            encoding="utf-8"
        )
        self.assertNotIn(".sb-presence-menu__custom input:focus-visible", sidebar_css)


if __name__ == "__main__":
    unittest.main()
