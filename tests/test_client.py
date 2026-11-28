import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

MODULE = runpy.run_path(str(Path(__file__).resolve().parents[1] / "mods/linear-dashboard/client.py"))


class LinearClientTest(unittest.TestCase):
    def test_cursor_pagination_rejects_repeated_cursors(self):
        def response(cursor):
            return {"nodes": [{"id": str(cursor)}], "pageInfo": {"hasNextPage": True, "endCursor": "a"}}

        with self.assertRaises(MODULE["LinearError"]):
            MODULE["all_pages"](response)

    def test_mentions_keep_read_state_and_prefer_comment_link(self):
        sample = {
            "id": "notification", "type": "issueCommentMention", "category": "mentions",
            "createdAt": "2026-01-02", "readAt": "2026-01-03",
            "actor": {"displayName": "Test User"},
            "issue": {"identifier": "EX-1", "title": "Example", "url": "https://linear.app/test/issue/EX-1"},
            "comment": {"body": "Fictional text", "url": "https://linear.app/test/issue/EX-1#comment-123"},
        }

        def response(_token, _query, args):
            if args["after"] is None:
                return {"notifications": {"nodes": [sample], "pageInfo": {"hasNextPage": True, "endCursor": "next"}}}
            return {"notifications": {"nodes": [dict(sample, id="other", category="commentsAndReplies",
                         type="issueNewComment")], "pageInfo": {"hasNextPage": False, "endCursor": "final"}}}

        with patch.dict(MODULE["mentions"].__globals__, {"graphql": response}):
            result = MODULE["mentions"]("fake-key")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["title"], "EX-1 · Example")
        self.assertEqual(result[0]["url"], sample["comment"]["url"])
        self.assertEqual(result[0]["readAt"], "2026-01-03")

    def test_only_linear_urls_leave_the_client(self):
        sanitize = MODULE["safe_url"]
        self.assertIsNone(sanitize("https://linear.app@unsafe.example/path"))
        self.assertIsNone(sanitize("https://unsafe.example/path"))
        self.assertEqual(sanitize("https://app.linear.app/example"), "https://app.linear.app/example")

    def test_macos_transport_passes_authentication_only_on_stdin(self):
        completed = MODULE["subprocess"].CompletedProcess([], 0, '{"data":{"viewer":{}}}\n200')
        with patch.object(MODULE["subprocess"], "run", return_value=completed) as run:
            result = MODULE["macos_post"]("test-key", b'{"query":"{viewer{id}}"}')
        argv = run.call_args.args[0]
        self.assertFalse(any("test-key" in arg for arg in argv))
        self.assertIn("Authorization: test-key", run.call_args.kwargs["input"])
        self.assertNotIn("--insecure", argv)
        self.assertNotIn("--location", argv)
        self.assertEqual(result, {"data": {"viewer": {}}})


if __name__ == "__main__":
    unittest.main()
