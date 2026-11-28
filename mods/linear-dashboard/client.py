"""Read the signed-in user's Linear assignments and mention notifications."""

import concurrent.futures
import json
import os
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

ENDPOINT = "https://api.linear.app/graphql"
SERVICE = "dev.herdr.linear-dashboard"
ACCOUNT = "linear"
HTTP_ERRORS = {400: "query", 401: "auth", 403: "auth", 429: "rate"}

ISSUES = """
query WorkspaceAssignments($after: String) {
  viewer {
    id displayName
    organization { id name urlKey }
    assignedIssues(first: 50, after: $after,
      filter: {state: {type: {nin: ["completed", "canceled"]}}}) {
      nodes {
        id identifier title url priority dueDate
        state { name type }
        project { id name }
        labels(first: 30) { nodes { name } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
}
"""

MENTIONS = """
query WorkspaceMentions($after: String) {
  notifications(first: 50, after: $after, includeArchived: true, orderBy: createdAt,
    filter: {type: {containsIgnoreCase: "mention"}}) {
    nodes {
      __typename id type category createdAt readAt archivedAt snoozedUntilAt
      actor { displayName }
      ... on IssueNotification {
        issue { identifier title url }
        comment { body url }
      }
      ... on ProjectNotification {
        project { name url }
        projectUpdate { url }
        document { title url }
        comment { body url }
      }
      ... on InitiativeNotification {
        initiative { name url }
        document { title url }
        comment { body url }
      }
      ... on DocumentNotification { documentId commentId }
    }
    pageInfo { hasNextPage endCursor }
  }
}
"""

DOCUMENT = """
query MentionDocument($id: String!) { document(id: $id) { title url } }
"""

COMMENT = """
query MentionComment($id: String) { comment(id: $id) { body url } }
"""

ID = re.compile(r"^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$", re.I)


class LinearError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(code)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def credential():
    token = os.environ.get("LINEAR_API_KEY", "").strip()
    if token:
        return token
    if sys.platform != "darwin":
        raise LinearError("setup")
    try:
        result = subprocess.run(
            ["/usr/bin/security", "find-generic-password", "-a", ACCOUNT, "-s", SERVICE, "-w"],
            capture_output=True, text=True, timeout=8, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise LinearError("keychain") from exc
    if result.returncode == 44 or (result.returncode == 0 and not result.stdout.strip()):
        raise LinearError("setup")
    if result.returncode != 0:
        raise LinearError("keychain")
    return result.stdout.strip()


def macos_post(token, body):
    if any(ord(char) < 32 for char in token):
        raise LinearError("auth")
    # System curl uses the macOS trust store. Read the authorization header
    # and request body from stdin so the key is absent from process arguments.
    config = "header = " + json.dumps("Authorization: " + token)
    config += "\ndata-binary = " + json.dumps(body.decode("ascii")) + "\n"
    try:
        result = subprocess.run(
            ["/usr/bin/curl", "--disable", "--silent", "--show-error",
             "--proto", "=https", "--max-time", "12",
             "--url", ENDPOINT, "--header", "Content-Type: application/json",
             "--write-out", "\n%{http_code}", "--config", "-"],
            input=config, capture_output=True, encoding="utf-8", timeout=15, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise LinearError("network") from exc
    if result.returncode != 0:
        raise LinearError("tls" if result.returncode in (60, 77) else "network")
    text, _, status = result.stdout.rpartition("\n")
    if status != "200":
        raise LinearError(HTTP_ERRORS.get(int(status), "network") if status.isdigit() else "network")
    return json.loads(text)


def python_post(token, body):
    request = urllib.request.Request(
        ENDPOINT, data=body,
        headers={"Authorization": token, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=12) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        raise LinearError(HTTP_ERRORS.get(exc.code, "network")) from exc
    except urllib.error.URLError as exc:
        code = "tls" if isinstance(exc.reason, ssl.SSLCertVerificationError) else "network"
        raise LinearError(code) from exc
    except OSError as exc:
        raise LinearError("network") from exc


def graphql(token, query, variables=None):
    body = json.dumps({"query": query, "variables": variables or {}}).encode()
    post = macos_post if sys.platform == "darwin" else python_post
    payload = post(token, body)
    if payload.get("errors"):
        codes = {str(error.get("extensions", {}).get("code", "")).lower() for error in payload["errors"]}
        if any("ratelimit" in code or "rate_limit" in code for code in codes):
            raise LinearError("rate")
        if any("auth" in code or "forbidden" in code for code in codes):
            raise LinearError("auth")
        raise LinearError("query")
    if not isinstance(payload.get("data"), dict):
        raise LinearError("query")
    return payload["data"]


def all_pages(fetch):
    cursor, seen, records = None, set(), {}
    while True:
        page = fetch(cursor)
        for node in page["nodes"]:
            records[node["id"]] = node
        info = page["pageInfo"]
        if not info["hasNextPage"]:
            return list(records.values())
        cursor = info["endCursor"]
        if not cursor or cursor in seen:
            raise LinearError("query")
        seen.add(cursor)


def safe_url(url):
    if not url:
        return None
    try:
        result = urllib.parse.urlsplit(url)
        if result.scheme == "https" and result.netloc in ("linear.app", "app.linear.app"):
            return result.geturl()
    except ValueError:
        pass
    return None


def assigned(token):
    viewer = {}

    def page(cursor):
        result = graphql(token, ISSUES, {"after": cursor})["viewer"]
        viewer.update(result)
        return result["assignedIssues"]

    items = all_pages(page)
    slim = []
    for item in items:
        project = item.get("project") or {}
        status = item.get("state") or {}
        if status.get("type") in ("completed", "canceled"):
            continue
        slim.append({
            "id": item["id"], "key": item["identifier"], "title": item["title"],
            "url": safe_url(item.get("url")), "priority": int(item.get("priority") or 0),
            "due": item.get("dueDate"), "status": status.get("name"),
            "projectId": project.get("id"), "project": project.get("name"),
            "labels": [label["name"] for label in (item.get("labels") or {}).get("nodes", [])],
        })
    organization = viewer.get("organization") or {}
    workspace = organization.get("urlKey")
    inbox = f"https://linear.app/{workspace}/inbox" if workspace and re.fullmatch(r"[\w-]+", workspace) else None
    return {"viewer": viewer.get("displayName"), "workspace": organization.get("name"),
            "account": [organization.get("id"), viewer.get("id")], "inbox": inbox, "issues": slim}


def mentions(token):
    rows = all_pages(lambda cursor: graphql(token, MENTIONS, {"after": cursor})["notifications"])
    result = []
    for item in rows:
        if item.get("category") != "mentions" and "mention" not in item["type"].lower():
            continue
        issue = item.get("issue") or {}
        comment = item.get("comment") or {}
        subject = issue or item.get("document") or item.get("project") or item.get("initiative") or {}
        title = subject.get("title") or subject.get("name")
        if issue.get("identifier") and title:
            title = f"{issue['identifier']} · {title}"
        result.append({
            "id": item["id"], "actor": (item.get("actor") or {}).get("displayName"),
            "title": title or ("Menzione in un documento" if item.get("documentId") else "Menzione in Linear"),
            "body": (comment.get("body") or "")[:2600],
            "url": safe_url(comment.get("url")) or safe_url((item.get("projectUpdate") or {}).get("url"))
                   or safe_url(subject.get("url")),
            "at": item["createdAt"], "readAt": item.get("readAt"), "archivedAt": item.get("archivedAt"),
            "snoozedUntil": item.get("snoozedUntilAt"),
            "documentId": item.get("documentId"), "commentId": item.get("commentId"),
        })
    return result


def snapshot(token):
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        issue_result = pool.submit(assigned, token)
        mention_result = pool.submit(mentions, token)
        issues = issue_result.result()
        try:
            return {**issues, "mentions": mention_result.result()}
        except LinearError as exc:
            return {**issues, "mentions": None, "mentionError": exc.code}


def document_details(token, doc_id, comment_id):
    result = {}
    if ID.fullmatch(doc_id):
        try:
            doc = graphql(token, DOCUMENT, {"id": doc_id})["document"]
            result.update(title=doc["title"], url=safe_url(doc.get("url")))
        except LinearError:
            pass
    if ID.fullmatch(comment_id):
        try:
            comment = graphql(token, COMMENT, {"id": comment_id})["comment"]
            result["body"] = (comment.get("body") or "")[:2600]
            result["url"] = safe_url(comment.get("url")) or result.get("url")
        except LinearError:
            pass
    return result


def main():
    try:
        token = credential()
        if sys.argv[1:2] == ["document"]:
            return document_details(token, *sys.argv[2:4])
        return snapshot(token)
    except LinearError as exc:
        return {"error": exc.code}
    except (ValueError, KeyError, TypeError):
        return {"error": "query"}


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False))
