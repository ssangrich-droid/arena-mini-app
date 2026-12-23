#!/usr/bin/env python3
"""Sync the latest photo posts from the public Telegram channel RSS feed into data.js."""

import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data.js"
IMAGES_DIR = ROOT / "images"
CHANNEL = "Eplcf"
RSS_URL = os.environ.get("TELEGRAM_RSS_URL", "https://tg.i-c-a.su/rss/Eplcf")
MAX_SYNCED_ITEMS = 10
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
IMAGE_NAME_RE = re.compile(r"^tg_Eplcf_(\d+)\.(?:jpg|jpeg|png|webp)$", re.IGNORECASE)
IMAGE_MAX_BYTES = 12 * 1024 * 1024

REWRITE_OVERRIDES = {
    839: {
        "title": "EPL AWARDS 2026: когда подведут итоги года",
        "text": "Итоги уходящего года в рамках EPL AWARDS 2026 подведут после завершения EPL MAJOR 2027.\n\nПредставление номинаций стартует уже завтра, а имена номинантов начнут публиковать с 27 января.",
    },
    837: {
        "title": "f1cus отстранён от турниров серии EPL до 01.04.2027",
        "text": "За нарушение пункта 5.1 игрок f1cus получил бан на турнирах серии EPL до 01.04.2027 (@EplGroupcf).",
    },
    836: {
        "title": "Квалификация к EPL MAJOR 2027 выходит на финишную прямую",
        "text": "Десятидневный отборочный этап подходит к завершению. Судьба последних трёх путёвок в основной этап EPL MAJOR 2027 решится в трёх оставшихся матчах.\n\nКто пройдёт в основной этап, а кто покинет квалификацию? Делитесь своими вариантами в комментариях.",
    },
    834: {
        "title": "В EPL MAJOR 2027 вместо AMKAL выступит Eternal Fire",
        "text": "В основном этапе предстоящего EPL MAJOR 2027 произошла замена: Eternal Fire выступит вместо AMKAL. На турнире команда представит Азиатский регион и встретится среди лучших коллективов европейского рейтинга.",
    },
    833: {
        "title": "GalaxiesGG стала четвёртой командой EPL MAJOR 2027",
        "text": "Четвёртой командой, которая пришла на EPL MAJOR 2027, стала GalaxiesGG. Harmony with nature отправляются в посев 2️⃣2️⃣.",
    },
    831: {
        "title": "EPL Verified: новая система доверия на турнирах",
        "text": "На турнирах EPL появилась новая система EPL Verified — знак доверия лиги к игрокам и командам. Отметку можно получить за активное участие в соревнованиях без нарушений, получения или взятия технических поражений и при соблюдении регламента.\n\nРешение о выдаче галочки лига принимает строго на своё усмотрение, оценивая выполнение всех перечисленных условий. Сейчас верифицированные профили есть у команд BIG и Godlike, а также у игроков Enchant, Unbroken, TON618, extaZ, 90, Chapp и phys1c666. Список будет обновлён по завершении квалификации.",
    },
}

TRANSLATION_OVERRIDES = {
    839: {
        "titleEn": "EPL AWARDS 2026: when the results of the year will be announced",
        "textEn": "The results of the outgoing year in EPL AWARDS 2026 will be summed up after EPL MAJOR 2027 finishes.\n\nThe presentation of nominations starts tomorrow, and the nominees will begin to be announced on 27 January.",
        "titleZh": "EPL AWARDS 2026：年度结果何时揭晓",
        "textZh": "EPL AWARDS 2026 年度评选结果将在 EPL MAJOR 2027 结束后揭晓。\n\n提名介绍将于明天开始，获提名者名单将从 1 月 27 日起公布。",
    },
    837: {
        "titleEn": "f1cus banned from EPL series tournaments until 01.04.2027",
        "textEn": "Player f1cus has been banned from EPL series tournaments until 01.04.2027 for violating clause 5.1 (@EplGroupcf).",
        "titleZh": "f1cus 被禁止参加 EPL 系列赛事至 2027 年 4 月 1 日",
        "textZh": "因违反第 5.1 条规定，选手 f1cus 被禁止参加 EPL 系列赛事至 2027 年 4 月 1 日（@EplGroupcf）。",
    },
    836: {
        "titleEn": "EPL MAJOR 2027 qualifiers enter the home stretch",
        "textEn": "The ten-day qualifying stage is nearing its end. The last three spots in the main stage of EPL MAJOR 2027 will be decided in the three remaining matches.\n\nWho will make it to the main stage, and who will leave the qualifiers? Share your predictions in the comments.",
        "titleZh": "EPL MAJOR 2027 预选赛进入最后冲刺",
        "textZh": "为期十天的预选赛即将结束。最后三个晋级 EPL MAJOR 2027 主赛阶段的名额将在剩余三场比赛中决出。\n\n谁将晋级主赛阶段，谁又将止步预选赛？欢迎在评论区分享你的预测。",
    },
    834: {
        "titleEn": "Eternal Fire to replace AMKAL at EPL MAJOR 2027",
        "textEn": "A change has been made in the main stage of the upcoming EPL MAJOR 2027: Eternal Fire will compete instead of AMKAL. At the tournament, the team will represent the Asian region and will play among the best teams in the European ranking.",
        "titleZh": "Eternal Fire 将代替 AMKAL 出战 EPL MAJOR 2027",
        "textZh": "即将举行的 EPL MAJOR 2027 主赛阶段参赛队伍发生变更：Eternal Fire 将代替 AMKAL 参赛。届时该队将代表亚洲赛区，与欧洲排名中的顶尖战队同场竞技。",
    },
    833: {
        "titleEn": "GalaxiesGG becomes the fourth team to join EPL MAJOR 2027",
        "textEn": "GalaxiesGG has become the fourth team to join EPL MAJOR 2027. Harmony with nature are placed in seed 2️⃣2️⃣.",
        "titleZh": "GalaxiesGG 成为第四支晋级 EPL MAJOR 2027 的战队",
        "textZh": "GalaxiesGG 成为第四支参加 EPL MAJOR 2027 的战队。Harmony with nature 进入 2️⃣2️⃣ 号种子位。",
    },
    831: {
        "titleEn": "EPL Verified: a new trust system for tournaments",
        "textEn": "A new EPL Verified system has appeared at EPL tournaments — a mark of the league's trust in players and teams. The badge can be earned for active participation in competitions without violations, receiving or accepting technical defeats, and for complying with the rules.\n\nThe league grants the verification check strictly at its own discretion, assessing whether all the above conditions are met. Currently, verified profiles belong to the teams BIG and Godlike, as well as the players Enchant, Unbroken, TON618, extaZ, 90, Chapp and phys1c666. The list will be updated after the qualifiers end.",
        "titleZh": "EPL Verified：赛事全新信任体系",
        "textZh": "EPL 赛事推出了全新的 EPL Verified 体系——代表联赛对选手和战队的信任标识。只要积极参与联赛赛事、无违规记录、未获得或接受技术性判负并遵守赛事规程，即可获得该认证标记。\n\n认证勾选标记由联赛全权决定是否发放，并将综合评估上述各项条件。目前获得认证的有战队 BIG 和 Godlike，以及选手 Enchant、Unbroken、TON618、extaZ、90、Chapp 和 phys1c666。名单将在预选赛结束后更新。",
    },
}

PARAPHRASE_REPLACEMENTS = (
    (r"\bв настоящее время\b", "сейчас"),
    (r"\bна данный момент\b", "сейчас"),
    (r"\bна турнирах\b", "на соревнованиях"),
    (r"\bв турнире\b", "в соревновании"),
    (r"\bпримет участие\b", "выступит"),
    (r"\bпримут участие\b", "выступят"),
    (r"\bприняли участие\b", "выступили"),
    (r"\bпринять участие\b", "выступить"),
    (r"\bпринимает участие\b", "выступает"),
    (r"\bсостоится\b", "пройдёт"),
    (r"\bсостоятся\b", "пройдут"),
    (r"\bсообщается\b", "уточняется"),
    (r"\bсообщают\b", "рассказывают"),
    (r"\bсообщает\b", "рассказывает"),
    (r"\bвстретится\b", "сыграет"),
    (r"\bвстретятся\b", "сыграют"),
    (r"\bначинается\b", "стартует"),
    (r"\bначн[её]тся\b", "стартует"),
    (r"\bзавершится\b", "закончится"),
    (r"\bпродолжается\b", "идёт"),
    (r"\bматчей\b", "поединков"),
    (r"\bматчах\b", "поединках"),
    (r"\bматчи\b", "поединки"),
    (r"\bматча\b", "поединка"),
    (r"\bматч\b", "поединок"),
    (r"\bигроков\b", "участников"),
    (r"\bигрокам\b", "участникам"),
    (r"\bигроками\b", "участниками"),
    (r"\bигроки\b", "участники"),
    (r"\bигрока\b", "участника"),
    (r"\bигроку\b", "участнику"),
    (r"\bигроком\b", "участником"),
    (r"\bигроке\b", "участнике"),
    (r"\bигрок\b", "участник"),
)

PARAPHRASE_INTROS = (
    "Коротко о главном из нового сообщения EPL LEAGUE.",
    "Собрали ключевые детали свежего анонса EPL LEAGUE.",
    "Последнее объявление EPL LEAGUE — главное в одном материале.",
)

PARAPHRASE_OUTROS = (
    "Следите за дальнейшими обновлениями лиги.",
    "Дополнительные подробности появятся по мере развития событий.",
    "Новая информация будет появляться в официальных сообщениях EPL LEAGUE.",
)


class SyncError(RuntimeError):
    pass


def local_name(tag):
    return str(tag).rsplit("}", 1)[-1].lower()


def http_get(url, timeout=40, retries=3, referer=None, accept=None):
    headers = {"User-Agent": USER_AGENT}
    if accept:
        headers["Accept"] = accept
        headers["Accept-Language"] = "ru,en;q=0.9"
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


def extract_description_photo(description):
    match = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', description, re.I | re.S)
    if not match:
        return ""
    url = html.unescape(match.group(1)).strip()
    if url.startswith("//"):
        url = "https:" + url
    return url if url.startswith(("http://", "https://")) else ""


def find_child_by_local_name(element, name):
    wanted = name.lower()
    for child in element:
        if local_name(child.tag) == wanted:
            return child
    return None


def parse_post_ref(link, guid):
    for raw in (guid, link):
        value = (raw or "").strip()
        if not value:
            continue
        match = re.search(r"/(?:s/)?([A-Za-z0-9_]+)/(\d+)(?:[?#].*)?$", value)
        if match and match.group(1).lower() == CHANNEL.lower():
            number = int(match.group(2))
            return number, f"{CHANNEL}/{number}"
    return None, ""


def parse_date(raw_value):
    value = (raw_value or "").strip()
    if not value:
        return ""
    try:
        parsed = parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        parsed = parsed.astimezone(timezone.utc)
        return parsed.strftime("%Y-%m-%dT%H:%M:%SZ")
    except Exception:  # noqa: BLE001 - preserve unexpected date strings as-is
        return value


def parse_channel_rss(channel):
    items = [child for child in channel if local_name(child.tag) == "item"]
    posts = []
    stats = {"items": len(items), "with_photo": 0, "with_text": 0, "complete": 0}

    for item in items:
        link = (find_child_by_local_name(item, "link").text or "").strip() if find_child_by_local_name(item, "link") is not None else ""
        guid_el = find_child_by_local_name(item, "guid")
        guid = (guid_el.text or "").strip() if guid_el is not None else ""
        num, post_ref = parse_post_ref(link, guid)

        description_el = find_child_by_local_name(item, "description")
        description = (description_el.text or "") if description_el is not None else ""
        text = html_fragment_to_text(description)

        photo_url = ""
        enclosure = find_child_by_local_name(item, "enclosure")
        if enclosure is not None:
            candidate = (enclosure.attrib.get("url") or "").strip()
            ctype = (enclosure.attrib.get("type") or "").lower()
            if candidate.startswith("//"):
                candidate = "https:" + candidate
            if candidate.startswith(("http://", "https://")) and (not ctype or ctype.startswith("image/")):
                photo_url = candidate
        if not photo_url:
            for child in item:
                if local_name(child.tag) in ("content", "thumbnail"):
                    candidate = (child.attrib.get("url") or "").strip()
                    ctype = (child.attrib.get("type") or "").lower()
                    if candidate.startswith("//"):
                        candidate = "https:" + candidate
                    if candidate.startswith(("http://", "https://")) and (not ctype or ctype.startswith("image/")):
                        photo_url = candidate
                        break
        if not photo_url:
            photo_url = extract_description_photo(description)

        if photo_url:
            stats["with_photo"] += 1
        if text:
            stats["with_text"] += 1
        if num is None or not photo_url or not text:
            continue

        pub_date_el = find_child_by_local_name(item, "pubdate")
        stats["complete"] += 1
        posts.append(
            {
                "num": num,
                "post_ref": post_ref,
                "text": text,
                "photo_url": photo_url,
                "published_at": parse_date(pub_date_el.text if pub_date_el is not None else ""),
            }
        )

    posts.sort(key=lambda entry: entry["num"], reverse=True)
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
        timeout=35,
        retries=3,
        referer=RSS_URL,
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


def is_synced_item(item):
    if not isinstance(item, dict):
        return False
    source = str(item.get("source") or "").strip().lower()
    if source == "telegram":
        return True
    raw_id = str(item.get("id") or "").strip()
    if re.match(r"^tg_?Eplcf_\d+$", raw_id, re.IGNORECASE):
        return True
    raw_post = str(item.get("postId") or item.get("post_id") or "").strip()
    if raw_post.lower().startswith(f"{CHANNEL.lower()}/"):
        return True
    image_name = Path(str(item.get("image") or "")).name
    if IMAGE_NAME_RE.match(image_name) and not source and not raw_id and not raw_post:
        return True
    return False


def load_document():
    raw = DATA_PATH.read_text(encoding="utf-8-sig")
    start = raw.index("{")
    end = raw.rindex("}")
    return json.loads(raw[start:end + 1])


def now_iso():
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def apply_case_like(original, replacement):
    if original.isupper() and len(original) > 1:
        return replacement.upper()
    if original[:1].isupper():
        return replacement[:1].upper() + replacement[1:]
    return replacement


def rewrite_plain_text(value):
    result = value
    for pattern, replacement in PARAPHRASE_REPLACEMENTS:
        result = re.sub(
            pattern,
            lambda match, repl=replacement: apply_case_like(match.group(0), repl),
            result,
            flags=re.IGNORECASE,
        )
    return result


def split_raw_title_body(raw_text):
    raw_text = (raw_text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    lines = [line.strip() for line in raw_text.split("\n")]
    non_empty = [index for index, line in enumerate(lines) if line]
    if len(non_empty) >= 2:
        first = non_empty[0]
        body = "\n".join(lines[first + 1:]).strip()
        if body:
            return lines[first], body
    text = " ".join(line for line in lines if line).strip()
    if not text:
        return "Новости EPL LEAGUE", ""
    match = re.match(r"^([^.!?…]{8,110}[.!?…])\s+(.+)$", text, re.S)
    if match:
        return match.group(1).strip(), match.group(2).strip()
    words = text.split()
    if len(words) > 12:
        return " ".join(words[:10]) + "…", text
    return "Новости EPL LEAGUE", text


def rewrite_post(num, raw_text):
    override = REWRITE_OVERRIDES.get(num) if isinstance(num, int) else None
    if override:
        return override["title"], override["text"]
    title, body = split_raw_title_body(raw_text)
    title = rewrite_plain_text(title)
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", body) if part.strip()]
    transformed = [rewrite_plain_text(part) for part in paragraphs] or [rewrite_plain_text(body)]
    index = (num if isinstance(num, int) else 0) % len(PARAPHRASE_INTROS)
    text = "\n\n".join([PARAPHRASE_INTROS[index]] + transformed + [PARAPHRASE_OUTROS[index]]).strip()
    if len(title) > 110:
        title = title[:107].rstrip() + "…"
    return title, text


def rss_cache_path():
    configured = os.environ.get("TELEGRAM_RSS_CACHE", "").strip()
    if configured:
        return Path(configured)
    temp_dir = os.environ.get("TEMP") or os.environ.get("TMP") or str(ROOT)
    return Path(temp_dir) / "gigatool" / "epl_rss_cache.xml"


def save_rss_cache(feed_bytes):
    cache_path = rss_cache_path()
    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = cache_path.with_suffix(cache_path.suffix + ".tmp")
        temp_path.write_bytes(feed_bytes)
        os.replace(temp_path, cache_path)
    except Exception as error:  # noqa: BLE001 - cache failure must not break a live sync
        print(f"WARN: cannot write RSS cache {cache_path}: {error}", file=sys.stderr)


def fetch_rss_feed():
    override = os.environ.get("TELEGRAM_RSS_FILE", "").strip()
    if override:
        override_path = Path(override)
        if not override_path.is_file():
            raise SyncError(f"TELEGRAM_RSS_FILE not found: {override_path}")
        return override_path.read_bytes(), f"local file {override_path}", True

    errors = []
    for attempt in range(2):
        try:
            data, content_type, _ = http_get(
                RSS_URL,
                timeout=22,
                retries=1,
                accept="application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8",
            )
            if data:
                return data, f"live {RSS_URL} ({content_type})", True
            errors.append("empty response")
        except SyncError as error:
            errors.append(str(error))
        if attempt == 0:
            time.sleep(4)

    cache_path = rss_cache_path()
    if cache_path.is_file() and cache_path.stat().st_size > 0:
        print(
            f"WARN: live RSS unavailable ({'; '.join(errors)}); using cached RSS {cache_path}",
            file=sys.stderr,
        )
        return cache_path.read_bytes(), f"cache {cache_path}", False
    raise SyncError("; ".join(errors))


def main():
    try:
        feed_bytes, source, save_to_cache = fetch_rss_feed()
    except SyncError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print(f"RSS source: {source}")
    if not feed_bytes:
        print("ERROR: empty RSS response", file=sys.stderr)
        return 1
    try:
        root = ET.fromstring(feed_bytes)
    except ET.ParseError as error:
        print(f"ERROR: invalid RSS XML ({error}, bytes={len(feed_bytes)}, source={source})", file=sys.stderr)
        return 1
    if save_to_cache:
        save_rss_cache(feed_bytes)
    channel = root if local_name(root.tag) == "channel" else find_child_by_local_name(root, "channel")
    if channel is None:
        print(f"ERROR: RSS has no channel element (root={root.tag}, source={source})", file=sys.stderr)
        return 1

    posts, stats = parse_channel_rss(channel)
    print(
        f"Telegram RSS parsed: items={stats['items']} with_photo={stats['with_photo']} "
        f"with_text={stats['with_text']} complete={stats['complete']}"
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
        if num is not None and is_synced_item(item):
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
        title, rewritten_text = rewrite_post(num, post["text"])
        translation = TRANSLATION_OVERRIDES.get(num, {})
        selected.append(
            {
                "id": f"tg_{CHANNEL}_{num}",
                "postId": post["post_ref"],
                "source": "telegram",
                "image": f"images/{image_path.name}",
                "title": title,
                "text": rewritten_text,
                "titleEn": translation.get("titleEn", ""),
                "textEn": translation.get("textEn", ""),
                "titleZh": translation.get("titleZh", ""),
                "textZh": translation.get("textZh", ""),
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
        raw_text = str(item.get("text") or "").strip()
        stored_title = str(item.get("title") or "").strip()
        if not image_name or not image_file.is_file() or not raw_text:
            continue
        if stored_title:
            title, text = stored_title, raw_text
        else:
            title, text = rewrite_post(num, raw_text)
        translation = TRANSLATION_OVERRIDES.get(num, {})
        entry = {
            "id": f"tg_{CHANNEL}_{num}",
            "postId": str(item.get("postId") or f"{CHANNEL}/{num}"),
            "source": "telegram",
            "image": f"images/{image_file.name}",
            "title": title,
            "text": text,
            "titleEn": str(item.get("titleEn") or "").strip() or translation.get("titleEn", ""),
            "textEn": str(item.get("textEn") or "").strip() or translation.get("textEn", ""),
            "titleZh": str(item.get("titleZh") or "").strip() or translation.get("titleZh", ""),
            "textZh": str(item.get("textZh") or "").strip() or translation.get("textZh", ""),
            "url": str(item.get("url") or f"https://t.me/{CHANNEL}/{num}"),
            "publishedAt": str(item.get("publishedAt") or ""),
        }
        selected.append(entry)
        seen_numbers.add(num)

    if not selected:
        print("ERROR: no posts could be downloaded or kept", file=sys.stderr)
        return 1

    selected.sort(key=lambda entry: int(str(entry["postId"]).rsplit("/", 1)[-1]), reverse=True)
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
        preview = item["text"][:80].replace("\n", " ")
        try:
            print(f" - {item['postId']} | {item['image']} | {preview}")
        except UnicodeEncodeError:
            safe_preview = preview.encode("ascii", "backslashreplace").decode("ascii")
            print(f" - {item['postId']} | {item['image']} | {safe_preview}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
