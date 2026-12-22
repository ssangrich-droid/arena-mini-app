#!/usr/bin/env python3
"""Sync the latest photo posts from the public Telegram channel preview into data.js."""

import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data.js"
IMAGES_DIR = ROOT / "images"
CHANNEL = "Eplcf"
CHANNEL_URL = f"https://t.me/s/{CHANNEL}"
MAX_SYNCED_ITEMS = 10
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
IMAGE_NAME_RE = re.compile(r"^tg_Eplcf_(\d+)\.(?:jpg|jpeg|png|webp)$", re.IGNORECASE)
IMAGE_MAX_BYTES = 12 * 1024 * 1024


class SyncError(RuntimeError):
    pass


def http_get(url, timeout=40, retries=3, referer=None):
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "ru,en;q=0.9",
    }
    if referer:
        headers["Referer"] = referer
    last_error = None
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(request, timeout=timeout) as response:
                data = response.read()
                return data, response.headers.get("Content-Type", ""), response.geturl()
        except Exception as error:  # noqa: BLE001 - retry any network/HTTP issue
            last_error = error
            if attempt + 1 < retries:
                time.sleep(3 * (attempt + 1))
    raise SyncError(f"GET {url} failed after {retries} attempts: {last_error}")


def html_fragment_to_text(fragment):
    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", fragment)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|div|blockquote|li|tr)>", "\n", text)
    text = re.sub(r"(?i)<li[^>]*>", "• ", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    text = html.unescape(text).replace("\xa0", " ")
    lines = [re.sub(r"[ \t\f\v]+", " ", line).strip() for line in text.splitlines()]
    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) > 5000:
        text = text[:4997].rstrip() + "..."
    return text


def extract_photo_url(block):
    for tag_match in re.finditer(
        r'<[a-z]+[^>]*class="[^"]*tgme_widget_message_photo_wrap[^"]*"[^>]*>',
        block,
        re.S,
    ):
        tag = html.unescape(tag_match.group(0))
        style_match = re.search(
            r"background-image\s*:\s*url\(([^)]+)\)", tag, re.S
        )
        if not style_match:
            continue
        url = style_match.group(1).strip().strip("'\"").strip()
        if url.startswith("//"):
            url = "https:" + url
        if url.startswith("http://") or url.startswith("https://"):
            return url
    return ""


def parse_channel_html(page_html):
    matches = list(re.finditer(r'<div[^>]*\bdata-post="([^"]+)"[^>]*>', page_html))
    posts = []
    stats = {"blocks": len(matches), "with_photo": 0, "with_text": 0, "complete": 0}
    for index, match in enumerate(matches):
        post_ref = html.unescape(match.group(1)).strip()
        if "/" not in post_ref:
            continue
        channel_part, number_part = post_ref.rsplit("/", 1)
        if channel_part.lower() != CHANNEL.lower() or not number_part.isdigit():
            continue
        start = match.start()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(page_html)
        block = page_html[start:end]

        photo_url = extract_photo_url(block)
        if photo_url:
            stats["with_photo"] += 1

        text_matches = re.findall(
            r'<div[^>]*class="[^"]*\btgme_widget_message_text\b[^"]*"[^>]*>(.*?)</div>',
            block,
            re.S,
        )
        text = ""
        for raw_text in reversed(text_matches):
            candidate = html_fragment_to_text(raw_text)
            if candidate:
                text = candidate
                break
        if text:
            stats["with_text"] += 1

        if not photo_url or not text:
            continue

        date_match = re.search(r'<time[^>]*datetime="([^"]+)"', block)
        published_at = html.unescape(date_match.group(1)).strip() if date_match else ""
        stats["complete"] += 1
        posts.append(
            {
                "num": int(number_part),
                "post_ref": post_ref,
                "text": text,
                "photo_url": photo_url,
                "published_at": published_at,
            }
        )

    posts.sort(key=lambda item: item["num"], reverse=True)
    return posts, stats


def detect_extension(data, content_type, url):
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    ctype = (content_type or "").lower()
    if "png" in ctype:
        return ".png"
    if "webp" in ctype:
        return ".webp"
    if "jpeg" in ctype or "jpg" in ctype:
        return ".jpg"
    path = urlparse(url).path.lower()
    for extension in (".jpg", ".jpeg", ".png", ".webp"):
        if path.endswith(extension):
            return ".jpg" if extension == ".jpeg" else extension
    return ".jpg"


def existing_image_for(num):
    for candidate in IMAGES_DIR.glob(f"tg_Eplcf_{num}.*"):
        if candidate.is_file() and candidate.stat().st_size > 0:
            return candidate
    return None


def download_image(num, photo_url):
    existing = existing_image_for(num)
    if existing is not None:
        return existing
    data, content_type, final_url = http_get(
        photo_url,
        timeout=45,
        retries=3,
        referer=CHANNEL_URL,
    )
    ctype = (content_type or "").lower()
    if not data or len(data) < 500 or "text/html" in ctype or data[:1] == b"<":
        raise SyncError(f"Invalid image response for post {num} ({ctype}, {len(data)} bytes)")
    if len(data) > IMAGE_MAX_BYTES:
        raise SyncError(f"Image too large for post {num}: {len(data)} bytes")
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    extension = detect_extension(data, ctype, final_url or photo_url)
    target = IMAGES_DIR / f"tg_Eplcf_{num}{extension}"
    target.write_bytes(data)
    return target


def synced_post_number(item):
    if not isinstance(item, dict):
        return None
    raw_post = str(item.get("postId") or item.get("post_id") or "").strip()
    if raw_post:
        tail = raw_post.rsplit("/", 1)[-1]
        if tail.isdigit():
            return int(tail)
    raw_id = str(item.get("id") or "").strip()
    match = re.match(r"^tg_?Eplcf_(\d+)$", raw_id, re.IGNORECASE)
    if match:
        return int(match.group(1))
    image_name = Path(str(item.get("image") or "")).name
    match = IMAGE_NAME_RE.match(image_name)
    if match:
        return int(match.group(1))
    return None


def load_document():
    raw = DATA_PATH.read_text(encoding="utf-8-sig")
    start = raw.index("{")
    end = raw.rindex("}")
    return json.loads(raw[start:end + 1])


def now_iso():
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def main():
    try:
        page_bytes, content_type, _ = http_get(CHANNEL_URL, timeout=40, retries=3)
    except SyncError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    page_html = page_bytes.decode("utf-8", errors="replace")
    if "tgme_widget_message" not in page_html:
        snippet = re.sub(r"\s+", " ", html_fragment_to_text(page_html))[:400]
        print(
            f"ERROR: Telegram preview did not contain messages (status content-type={content_type}, bytes={len(page_bytes)}). "
            f"Page text: {snippet}",
            file=sys.stderr,
        )
        return 1

    posts, stats = parse_channel_html(page_html)
    print(
        "Telegram preview parsed: "
        f"blocks={stats['blocks']} with_photo={stats['with_photo']} with_text={stats['with_text']} complete={stats['complete']}"
    )
    if not posts:
        print("ERROR: no photo posts with text were found", file=sys.stderr)
        return 1

    doc = load_document()
    old_news = doc.get("news") if isinstance(doc.get("news"), list) else []

    manual_items = []
    existing_synced = {}
    for item in old_news:
        if not isinstance(item, dict):
            continue
        num = synced_post_number(item)
        if num is not None and (item.get("source") == "telegram" or item.get("id") or item.get("postId") or IMAGE_NAME_RE.match(Path(str(item.get("image") or "")).name) or item.get("source") == "telegram"):
            existing_synced[num] = item
        elif num is not None and (item.get("source") in (None, "telegram")):
            # Synced entries created by an older/manual editor pass can lose metadata; recognize them by image filename.
            existing_synced[num] = item
        else:
            manual_items.append(item)

    selected = []
    seen_numbers = set()
    failed_numbers = set()

    for post in posts:
        if len(selected) >= MAX_SYNCED_ITEMS:
            break
        num = post["num"]
        if num in seen_numbers or num in failed_numbers:
            continue
        try:
            image_path = download_image(num, post["photo_url"])
        except SyncError as error:
            print(f"WARN: {error}", file=sys.stderr)
            failed_numbers.add(num)
            continue
        seen_numbers.add(num)
        selected.append(
            {
                "id": f"tg_{CHANNEL}_{num}",
                "postId": post["post_ref"],
                "source": "telegram",
                "image": f"images/{image_path.name}",
                "text": post["text"],
                "url": f"https://t.me/{post['post_ref']}",
                "publishedAt": post["published_at"],
            }
        )

    existing_sorted = sorted(existing_synced.items(), key=lambda pair: pair[0], reverse=True)
    for num, item in existing_sorted:
        if len(selected) >= MAX_SYNCED_ITEMS:
            break
        if num in seen_numbers:
            continue
        image_name = Path(str(item.get("image") or "")).name
        image_file = IMAGES_DIR / image_name
        text = str(item.get("text") or "").strip()
        if not image_name or not image_file.is_file() or not text:
            continue
        entry = {
            "id": f"tg_{CHANNEL}_{num}",
            "postId": str(item.get("postId") or f"{CHANNEL}/{num}"),
            "source": "telegram",
            "image": f"images/{image_file.name}",
            "text": text,
            "url": str(item.get("url") or f"https://t.me/{CHANNEL}/{num}"),
            "publishedAt": str(item.get("publishedAt") or ""),
        }
        selected.append(entry)
        seen_numbers.add(num)

    selected.sort(key=lambda item: int(str(item["postId"]).rsplit("/", 1)[-1]), reverse=True)
    proposed_news = manual_items + selected

    before_news_json = json.dumps(old_news, ensure_ascii=False, sort_keys=True)
    after_news_json = json.dumps(proposed_news, ensure_ascii=False, sort_keys=True)

    keep_names = {Path(item["image"]).name for item in selected}
    removed_files = []
    for image_file in IMAGES_DIR.glob("tg_Eplcf_*"):
        if image_file.is_file() and image_file.name not in keep_names:
            image_file.unlink()
            removed_files.append(image_file.name)

    images_changed = bool(removed_files)
    for item in selected:
        image_file = ROOT / item["image"]
        if not image_file.exists():
            images_changed = True
        elif image_file.stat().st_size < 500:
            images_changed = True

    if before_news_json == after_news_json and not images_changed:
        print(f"News already up to date: synced={len(selected)} manual={len(manual_items)} total={len(proposed_news)}")
        return 0

    doc["news"] = proposed_news
    doc["updatedAt"] = now_iso()
    DATA_PATH.write_text(
        "window.ARENA_DATA = " + json.dumps(doc, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf-8",
        newline="\n",
    )
    print(
        f"News updated: synced={len(selected)} manual={len(manual_items)} total={len(proposed_news)} "
        f"removed_files={len(removed_files)} updatedAt={doc['updatedAt']}"
    )
    for item in selected:
        print(f" - {item['postId']} | {item['image']} | {item['text'][:80].replace(chr(10), ' ')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
