(function () {
  'use strict';

  var DATA = (window.ARENA_DATA && typeof window.ARENA_DATA === 'object') ? window.ARENA_DATA : null;
  var app = document.getElementById('app');
  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  var STATUS_LABEL = { upcoming: 'Анонс', open: 'Регистрация', live: 'Идёт', finished: 'Завершён' };
  var STATUS_ORDER = { live: 0, open: 1, upcoming: 1, finished: 2 };
  var REGION_LABEL = { europe: 'Европа', asia: 'Азия', world: 'Мир', other: 'Другое' };

  if (!DATA) {
    if (app) {
      app.innerHTML = '<div class="container" style="padding:60px 0"><div class="empty-state"><div class="empty-icon">!</div><strong>Данные EPL League не загружены</strong><p>Файл data.js недоступен. Обновите страницу или опубликуйте данные из редактора ещё раз.</p></div></div>';
    }
    return;
  }

  var tournaments = Array.isArray(DATA.tournaments) ? DATA.tournaments.filter(Boolean) : [];
  var teams = Array.isArray(DATA.teams) ? DATA.teams.filter(Boolean) : [];
  var players = Array.isArray(DATA.players) ? DATA.players.filter(Boolean) : [];
  var news = Array.isArray(DATA.news) ? DATA.news.filter(Boolean) : [];
  var hof = Array.isArray(DATA.hallOfFame) ? DATA.hallOfFame.filter(Boolean) : [];
  var banners = Array.isArray(DATA.banners) ? DATA.banners.filter(Boolean) : [];
  var awardYears = normalizeAwardYears(DATA.awardsYears, DATA.awardsSections);
  var teamsSorted = teams.slice().sort(function (a, b) {
    var diff = (Number(b.vrs) || 0) - (Number(a.vrs) || 0);
    return diff !== 0 ? diff : String(a.name || '').localeCompare(String(b.name || ''), 'ru');
  });
  var teamByName = {};
  teams.forEach(function (team) {
    var key = String(team.name || '').trim().toLowerCase();
    if (key) teamByName[key] = team;
  });
  var playerById = {};
  players.forEach(function (player) {
    if (player && player.id != null) playerById[String(player.id)] = player;
  });

  var state = {
    tourStatus: 'all',
    tourQuery: '',
    teamRegion: 'all',
    teamQuery: '',
    playerQuery: '',
    playerTeam: 'all',
    newsQuery: ''
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function mediaUrl(url) {
    var value = String(url == null ? '' : url).trim();
    if (!value) return '';
    if (/^(https?:)?\/\//i.test(value) || /^(data|blob):/i.test(value)) return value;
    value = value.replace(/^\.\//, '');
    if (value.charAt(0) === '/') return value;
    if (value.indexOf('../') === 0) return value;
    return '../' + value;
  }

  function safeUrl(url) {
    var value = String(url == null ? '' : url).trim();
    if (!value) return '';
    try {
      var parsed = new URL(value, window.location.href);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch (error) { /* ignore invalid links */ }
    return '';
  }

  function imageTag(src, alt, cls, eager) {
    var url = mediaUrl(src);
    if (!url) return '';
    return '<img src="' + esc(url) + '" alt="' + esc(alt || '') + '"' + (cls ? ' class="' + esc(cls) + '"' : '') +
      (eager ? ' loading="eager"' : ' loading="lazy"') +
      ' decoding="async" onerror="this.onerror=null;this.style.display=\'none\'">';
  }

  function initials(value, count) {
    var parts = String(value == null ? '' : value).trim().split(/[\s._-]+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, count || 2).toUpperCase();
    return parts.slice(0, Math.max(1, count || 2)).map(function (part) { return part.charAt(0); }).join('').toUpperCase().slice(0, 3);
  }

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function formatRub(value) {
    var n = num(value);
    if (n === null) return 'Призовой фонд не указан';
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽';
  }

  function plural(count, one, few, many) {
    var n = Math.abs(Math.round(Number(count) || 0));
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function parseDateValue(value) {
    if (!value) return null;
    var str = String(value).trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }

  function dateTimestamp(value) {
    var d = parseDateValue(value);
    return d ? d.getTime() : 0;
  }

  function formatDateLong(value) {
    var d = parseDateValue(value);
    if (!d) return 'Дата не указана';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatDateShort(value) {
    var d = parseDateValue(value);
    if (!d) return 'Дата не указана';
    return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatDateShortTime(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()];
  }

  function formatUpdated(value) {
    var d = parseDateValue(value);
    if (!d) return '';
    try {
      return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
    } catch (error) {
      return formatDateLong(value);
    }
  }

  function statusGroup(status) {
    var s = String(status || 'upcoming').toLowerCase();
    if (s === 'live') return 'live';
    if (s === 'finished') return 'finished';
    return 'upcoming';
  }

  function statusLabel(status) {
    var s = String(status || 'upcoming').toLowerCase();
    return STATUS_LABEL[s] || 'Анонс';
  }

  function regionLabel(region) {
    var key = String(region || '').toLowerCase();
    return REGION_LABEL[key] || (region ? String(region) : 'Регион не указан');
  }

  function ratingTier(value) {
    if (value === null || value === undefined) return { key: 'none', label: 'НЕТ РЕЙТИНГА' };
    if (value < 0.96) return { key: 'low', label: 'LOW' };
    if (value <= 1.00) return { key: 'average', label: 'AVERAGE' };
    if (value <= 1.49) return { key: 'good', label: 'GOOD' };
    return { key: 'elite', label: 'ELITE' };
  }

  function rateClass(value) {
    var key = ratingTier(value).key;
    return key === 'none' ? '' : 'rating-value-' + key;
  }

  function formatRating(value) {
    return value === null || value === undefined ? '—' : Number(value).toFixed(2);
  }

  function verifiedMark(flag) {
    return flag ? '<span class="verified" title="Подтверждённый профиль" aria-label="Подтверждённый профиль">✓</span>' : '';
  }

  function teamLogo(team, size, eager) {
    var img = team && team.avatar ? imageTag(team.avatar, team.name || 'Логотип команды', 'logo-img', eager) : '';
    return '<span class="team-logo team-logo-' + esc(size || 'sm') + '"><span class="logo-fallback">' + esc(initials(team && team.name, 3)) + '</span>' + img + '</span>';
  }

  function playerAvatar(player, size, eager) {
    var src = player && (player.avatar || player.photo) ? (player.avatar || player.photo) : '';
    var img = src ? imageTag(src, player.name || 'Игрок', 'logo-img', eager) : '';
    return '<span class="player-avatar player-avatar-' + esc(size || 'sm') + '"><span class="logo-fallback">' + esc(initials(player && player.name, 2)) + '</span>' + img + '</span>';
  }

  function rosterAvatar(player) {
    var src = player && (player.avatar || player.photo) ? (player.avatar || player.photo) : '';
    var img = src ? imageTag(src, player.name || 'Игрок', 'logo-img', false) : '';
    return '<span class="roster-avatar"><span class="logo-fallback">' + esc(initials(player && player.name, 2)) + '</span>' + img + '</span>';
  }

  function placeholderRosterCard() {
    return '<div class="roster-card is-placeholder"><span class="roster-avatar"><span class="logo-fallback">?</span>' +
      imageTag('images/placeholder-silhouette.png', '', 'placeholder-img', false) +
      '</span><strong>Игрок не указан</strong><small>—</small></div>';
  }

  function worldRankOf(team) {
    return teamsSorted.indexOf(team) + 1;
  }

  function regionTeamsOf(region) {
    var key = String(region || 'other');
    return teamsSorted.filter(function (team) { return String(team.region || 'other') === key; });
  }

  function regionRankOf(team) {
    var list = regionTeamsOf(team.region);
    return list.indexOf(team) + 1;
  }

  function playerTeams(player) {
    if (!player) return [];
    return teamsSorted.filter(function (team) {
      return Array.isArray(team.roster) && team.roster.map(String).indexOf(String(player.id)) !== -1;
    });
  }

  function playerOverall(player) {
    var values = (player && Array.isArray(player.ratings) ? player.ratings : []).map(function (r) {
      return r && typeof r === 'object' ? num(r.rating) : null;
    }).filter(function (v) { return v !== null; });
    if (!values.length) return null;
    return values.reduce(function (sum, v) { return sum + v; }, 0) / values.length;
  }

  function getLiveTours() {
    return tournaments.filter(function (t) { return statusGroup(t.status) === 'live'; });
  }

  function getUpcomingTours() {
    return tournaments.filter(function (t) { return statusGroup(t.status) === 'upcoming'; }).sort(function (a, b) {
      var da = dateTimestamp(a.date) || Number.MAX_SAFE_INTEGER;
      var db = dateTimestamp(b.date) || Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }

  function getFinishedTours() {
    return tournaments.filter(function (t) { return statusGroup(t.status) === 'finished'; }).sort(function (a, b) {
      return (dateTimestamp(b.date) || 0) - (dateTimestamp(a.date) || 0);
    });
  }

  function sortActiveFirst(list) {
    return list.slice().sort(function (a, b) {
      var sa = STATUS_ORDER[String(a.status || '').toLowerCase()];
      var sb = STATUS_ORDER[String(b.status || '').toLowerCase()];
      if (sa === undefined) sa = 1;
      if (sb === undefined) sb = 1;
      if (sa !== sb) return sa - sb;
      var da = dateTimestamp(a.date) || 0;
      var db = dateTimestamp(b.date) || 0;
      if (sa === 2) return db - da;
      if (da !== db) return da - db;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ru');
    });
  }

  function newsOrdered() {
    return news.map(function (item, index) {
      return { item: item, index: index, time: dateTimestamp(item.publishedAt) || 0 };
    }).sort(function (a, b) {
      return (b.time - a.time) || (a.index - b.index);
    }).map(function (entry) { return entry.item; });
  }

  function activeBanners() {
    var source = banners.length ? banners : (DATA.banner && DATA.banner.image ? [DATA.banner] : []);
    return source.filter(function (item) { return item && (item.image || item.url); });
  }

  function excerpt(text, limit) {
    var clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (clean.length <= limit) return clean;
    var cut = clean.slice(0, limit - 1);
    var lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > limit * 0.55) cut = cut.slice(0, lastSpace);
    return cut.replace(/[,.;:\-–—\s]+$/, '') + '…';
  }

  function paragraphsHtml(text) {
    var raw = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (!raw) return '';
    return raw.split(/\n{2,}/).map(function (part) {
      var clean = part.trim();
      if (!clean) return '';
      return '<p>' + esc(clean).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function badgeList(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (item) {
      if (!item) return null;
      var label = '';
      var count = null;
      if (typeof item === 'string') {
        var parsed = /^(\d+)\s*[x×]\s*(.+)$/i.exec(item.trim());
        if (parsed) { count = Number(parsed[1]); label = parsed[2].trim(); } else { label = item.trim(); }
      } else if (typeof item === 'object') {
        label = String(item.label || item.title || item.name || item.text || '').trim();
        if (item.count != null) count = Number(item.count);
        else if (item.amount != null) count = Number(item.amount);
      }
      if (!label) return null;
      var low = label.toLowerCase();
      var tone = low.indexOf('mvp') !== -1 ? 'major-mvp' : (low.indexOf('winner') !== -1 ? 'major-winner' : 'neutral');
      var text = label;
      if (count && !/^\d+\s*[x×]/i.test(label)) text = count + ' x ' + label;
      return { label: text, tone: tone };
    }).filter(Boolean);
  }

  function badgesHtml(raw) {
    var items = badgeList(raw);
    if (!items.length) return '';
    return '<div class="badge-row">' + items.map(function (item) {
      return '<span class="badge-pill ' + item.tone + '">' + esc(item.label) + '</span>';
    }).join('') + '</div>';
  }

  function existingPlayerCard(player, small) {
    if (!player) return placeholderRosterCard();
    var overall = playerOverall(player);
    var tier = ratingTier(overall);
    var ratingClass = tier.key === 'none' ? '' : ' rating-' + tier.key;
    return '<a class="roster-card" href="#/player/' + esc(encodeURIComponent(player.id)) + '">' +
      rosterAvatar(player) +
      '<strong>' + esc(player.name || 'Игрок') + '</strong>' +
      '<small class="' + (ratingClass.trim()) + '">' + (small ? '' : 'RATING ') + esc(formatRating(overall)) + '</small>' +
      '</a>';
  }

  function emptyState(icon, title, text) {
    return '<div class="empty-state"><div class="empty-icon" aria-hidden="true">' + esc(icon || '—') + '</div><strong>' + esc(title || 'Пока пусто') + '</strong><p>' + esc(text || '') + '</p></div>';
  }

  function factChip(label, valueHtml) {
    return '<span class="fact-chip">' + esc(label) + ' <b>' + esc(valueHtml) + '</b></span>';
  }

  function tournamentCover(tournament) {
    var src = tournament.image || tournament.banner || '';
    return '<div class="tour-cover">' +
      imageTag(src, tournament.name || 'Турнир', 'tour-cover-img', false) +
      '<span class="tour-cover-shade"></span>' +
      '<span class="tour-status ' + statusGroup(tournament.status) + '">' + esc(statusLabel(tournament.status)) + '</span>' +
      '<span class="tour-monogram">' + esc(initials(tournament.name, 2)) + '</span>' +
      '</div>';
  }

  function tournamentCard(tournament) {
    var group = statusGroup(tournament.status);
    var placesCount = Array.isArray(tournament.places) ? tournament.places.length : 0;
    var matchesCount = Array.isArray(tournament.matches) ? tournament.matches.length : 0;
    var tail = group === 'finished' ? (placesCount ? 'итоги опубликованы' : 'завершён') : (group === 'live' ? 'идёт сейчас' : (matchesCount ? plural(matchesCount, 'матч', 'матча', 'матчей') : 'анонс турнира'));
    var meta = formatDateShort(tournament.date) + (tournament.region ? ' · ' + regionLabel(tournament.region) : '');
    return '<a class="tour-card" href="#/tournament/' + esc(encodeURIComponent(tournament.id)) + '">' +
      tournamentCover(tournament) +
      '<div class="tour-body">' +
        '<h3>' + esc(tournament.name || 'Турнир EPL League') + '</h3>' +
        '<span class="tour-meta">' + esc(meta) + '</span>' +
        '<div class="tour-prize"><span>' + esc(formatRub(tournament.prize)) + '</span><span>' + esc(tail) + '</span></div>' +
      '</div>' +
    '</a>';
  }

  function heroEventCard() {
    var live = getLiveTours();
    var upcoming = getUpcomingTours();
    var finished = getFinishedTours();
    var featured = live[0] || upcoming[0] || finished[0];
    if (!featured) {
      return '<div class="match-card hero-event-card"><div class="match-top"><span class="live-pill is-next">EPL LEAGUE</span></div><p class="match-meta">Календарь турниров появится здесь после публикации в редакторе.</p></div>';
    }
    var group = statusGroup(featured.status);
    var isLive = group === 'live';
    var isUpcoming = group === 'upcoming';
    var href = '#/tournament/' + encodeURIComponent(featured.id);
    var topLabel = isLive ? 'LIVE' : (isUpcoming ? 'NEXT EVENT' : 'LAST EVENT');
    var secondLabel = group === 'finished' ? 'Победитель' : 'Статус';
    var places = Array.isArray(featured.places) ? featured.places : [];
    var secondValue = group === 'finished' ? (places[0] || '—') : statusLabel(featured.status);
    var future = isLive ? upcoming.slice(0, 2) : upcoming.slice(1, 3);
    var futureHtml = future.length ? '<div class="hero-upcoming">' + future.map(function (item) {
      return '<a class="hero-upcoming-row" href="#/tournament/' + esc(encodeURIComponent(item.id)) + '"><span>' + esc(item.name || 'Турнир') + '</span><span>' + esc(formatDateShort(item.date)) + '</span></a>';
    }).join('') + '</div>' : '';
    return '<div class="match-card hero-event-card">' +
      '<div class="match-top"><span class="live-pill ' + (isLive ? '' : 'is-next') + '">' + topLabel + '</span><span class="match-tour">' + esc(regionLabel(featured.region)) + ' · ' + esc(formatDateShort(featured.date)) + '</span></div>' +
      '<a class="hero-event-name" href="' + esc(href) + '">' + esc(featured.name || 'Турнир EPL League') + '</a>' +
      '<div class="hero-event-grid">' +
        '<div><span>Призовой фонд</span><b>' + esc(formatRub(featured.prize)) + '</b></div>' +
        '<div><span>' + secondLabel + '</span><b>' + esc(secondValue) + '</b></div>' +
      '</div>' +
      futureHtml +
      '<a class="btn btn-primary btn-block" href="' + esc(href) + '">' + (isLive ? 'Смотреть турнир' : 'Открыть турнир') + ' →</a>' +
    '</div>';
  }

  function viewHome() {
    var allCount = tournaments.length;
    var teamCount = teams.length;
    var playerCount = players.length;
    var maxPrize = tournaments.reduce(function (max, t) { var n = num(t.prize); return n !== null && n > max ? n : max; }, 0);
    var topTeams = teamsSorted.slice(0, 5);
    var recentNews = newsOrdered().slice(0, 4);
    var featuredTours = sortActiveFirst(tournaments).slice(0, 3);
    var topTeamInitials = teamsSorted.slice(0, 4).map(function (team) { return '<span>' + esc(initials(team.name, 2)) + '</span>'; }).join('');
    var promo = activeBanners();
    var html = '';

    html += '<section class="hero"><div class="container hero-grid">' +
      '<div class="hero-copy">' +
        '<span class="kicker">Турнирный оператор · сезон 2027</span>' +
        '<h1 class="hero-title">Турниры, которые собирают арену.</h1>' +
        '<p class="hero-lead">EPL League проводит турниры по CS2: календарь, сетки, статистика каждого матча и прозрачный призовой фонд в рублях — в одном месте.</p>' +
        '<div class="hero-actions"><a class="btn btn-primary" href="#/tournaments">Смотреть турниры →</a><a class="btn btn-ghost" href="#/teams">Открыть рейтинг</a></div>' +
        '<div class="hero-social"><span class="avatar-stack" aria-hidden="true">' + topTeamInitials + '</span><span>' + teamCount + ' ' + plural(teamCount, 'команда', 'команды', 'команд') + ' · ' + playerCount + ' ' + plural(playerCount, 'игрок', 'игрока', 'игроков') + ' · ' + allCount + ' ' + plural(allCount, 'турнир', 'турнира', 'турниров') + ' в календаре</span></div>' +
      '</div>' +
      '<div class="hero-visual"><span class="hero-orbit" aria-hidden="true"></span><span class="hero-watermark" aria-hidden="true">EPL</span>' + heroEventCard() + '</div>' +
    '</div></section>';

    html += '<div class="stats-strip">' +
      '<div class="stat-box"><b>' + allCount + '</b><span>турниров в календаре</span></div>' +
      '<div class="stat-box"><b>' + teamCount + '</b><span>' + plural(teamCount, 'команда', 'команды', 'команд') + ' в рейтинге</span></div>' +
      '<div class="stat-box"><b>' + playerCount + '</b><span>' + plural(playerCount, 'профиль', 'профиля', 'профилей') + ' игроков</span></div>' +
      '<div class="stat-box"><b>' + esc(formatRub(maxPrize)) + '</b><span>крупнейший призовой фонд</span><em>призовые указаны в рублях</em></div>' +
    '</div>';

    if (featuredTours.length) {
      html += '<section class="section"><div class="container">' +
        '<div class="section-head"><div><h2>Турниры</h2><p>Актуальные события лиги: от анонсов до итоговых таблиц.</p></div><a class="section-link" href="#/tournaments">Все турниры →</a></div>' +
        '<div class="tour-grid">' + featuredTours.map(tournamentCard).join('') + '</div>' +
      '</div></section>';
    }

    html += '<section class="section"><div class="container split-grid">' +
      '<div class="panel">' +
        '<div class="panel-title"><span>Рейтинг команд</span><a class="section-link" href="#/teams">Весь рейтинг →</a></div>' +
        (topTeams.length ? topTeams.map(function (team, index) {
          return '<a class="rank-row" href="#/team/' + esc(encodeURIComponent(team.name)) + '">' +
            '<span class="rank-num">' + pad2(index + 1) + '</span>' +
            teamLogo(team, 'xs') +
            '<span class="rank-team">' + esc(team.name) + '</span>' +
            '<span class="rank-pts">' + esc(Number(team.vrs) || 0) + ' VRS</span>' +
          '</a>';
        }).join('') : emptyState('—', 'Рейтинг пока пуст', 'Команды появятся после публикации данных.')) +
      '</div>' +
      '<div class="panel">' +
        '<div class="panel-title"><span>Новости</span><a class="section-link" href="#/news">Все новости →</a></div>' +
        (recentNews.length ? recentNews.map(function (item) {
          return '<a class="news-list-item" href="#/news/' + esc(encodeURIComponent(item.id)) + '">' +
            (parseDateValue(item.publishedAt) ? '<time datetime="' + esc(item.publishedAt) + '">' + esc(formatDateLong(item.publishedAt)) + '</time>' : '<time>EPL League</time>') +
            '<h4>' + esc(item.title || 'Новость EPL League') + '</h4>' +
          '</a>';
        }).join('') : emptyState('—', 'Новостей пока нет', 'Свежие публикации появятся здесь.') ) +
      '</div>' +
    '</div></section>';

    if (promo.length) {
      html += '<section class="section"><div class="container">' +
        '<div class="section-head"><div><h2>Анонсы и партнёры</h2><p>Официальные баннеры EPL League.</p></div></div>' +
        '<div class="banner-grid">' + promo.map(function (item) {
          var href = safeUrl(item.url);
          var inner = imageTag(item.image, 'Баннер EPL League', '', false) +
            '<span class="banner-shade"></span>' +
            (item.text ? '<span class="banner-caption">' + esc(item.text) + '</span>' : '') +
            '<span class="banner-go">' + (href ? 'Перейти →' : 'EPL League') + '</span>';
          return href
            ? '<a class="banner-card" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>'
            : '<div class="banner-card">' + inner + '</div>';
        }).join('') + '</div>' +
      '</div></section>';
    }

    html += '<div class="container"><div class="cta-band">' +
      '<div><h3>Следите за турнирами EPL League</h3><p>Анонсы, результаты и подробности — в официальном Telegram-канале лиги.</p></div>' +
      '<a class="btn btn-primary" href="https://t.me/EPLcf" target="_blank" rel="noopener noreferrer">Перейти в Telegram →</a>' +
    '</div></div>';

    return { html: html, nav: 'home', title: 'EPL League — турнирный оператор' };
  }

  function pageHero(kicker, title, lead, factsHtml) {
    return '<section class="page-hero"><div class="container">' +
      '<span class="kicker">' + esc(kicker) + '</span>' +
      '<h1 class="page-title">' + esc(title) + '</h1>' +
      '<p class="page-lead">' + esc(lead) + '</p>' +
      (factsHtml ? '<div class="page-facts">' + factsHtml + '</div>' : '') +
    '</div></section>';
  }

  function filteredTournaments() {
    var query = state.tourQuery.trim().toLowerCase();
    return sortActiveFirst(tournaments.filter(function (tournament) {
      if (state.tourStatus !== 'all' && statusGroup(tournament.status) !== state.tourStatus) return false;
      if (query && String(tournament.name || '').toLowerCase().indexOf(query) === -1) return false;
      return true;
    }));
  }

  function renderTournamentsList() {
    var box = document.getElementById('tourList');
    var countEl = document.getElementById('tourResultCount');
    if (!box) return;
    var list = filteredTournaments();
    if (countEl) countEl.textContent = 'Показано ' + list.length + ' из ' + tournaments.length;
    box.innerHTML = list.length ? list.map(tournamentCard).join('') : emptyState('∅', 'Турниры не найдены', 'Измените фильтр или поисковый запрос — подходящих событий в календаре нет.');
  }

  function viewTournaments() {
    var counts = { all: tournaments.length, upcoming: 0, live: 0, finished: 0 };
    tournaments.forEach(function (t) { counts[statusGroup(t.status)] += 1; });
    var filters = [['all', 'Все'], ['upcoming', 'Анонс'], ['live', 'Идут'], ['finished', 'Завершены']];
    var html = pageHero('Календарь сезона', 'Турниры EPL League', 'Календарь, сетки, матчи и призовые фонды лиги. Выберите статус турнира или найдите событие по названию.',
      factChip('Всего', counts.all) + factChip('Анонс', counts.upcoming) + factChip('Идут', counts.live) + factChip('Завершены', counts.finished));
    html += '<section class="section section-tight"><div class="container">' +
      '<div class="toolbar">' +
        '<div class="filter-chips" id="tourFilters" role="group" aria-label="Фильтр турниров по статусу">' +
          filters.map(function (f) {
            return '<button class="filter-chip' + (state.tourStatus === f[0] ? ' active' : '') + '" type="button" data-tour-status="' + f[0] + '" aria-pressed="' + (state.tourStatus === f[0] ? 'true' : 'false') + '">' + f[1] + ' <span>' + counts[f[0]] + '</span></button>';
          }).join('') +
        '</div>' +
        '<div class="toolbar-right"><span class="toolbar-count" id="tourResultCount"></span><label class="search-box"><span class="sr-only" hidden>Поиск турнира</span><input class="search-input" id="tourSearch" type="search" placeholder="Поиск турнира…" value="' + esc(state.tourQuery) + '" autocomplete="off"></label></div>' +
      '</div>' +
      '<div class="tour-grid" id="tourList"></div>' +
    '</div></section>';
    return { html: html, nav: 'tournaments', title: 'Турниры — EPL League' };
  }

  function tournamentMatchesHtml(tournament) {
    var matches = Array.isArray(tournament.matches) ? tournament.matches : [];
    if (!matches.length) return '';
    var html = '<div class="match-list">';
    matches.forEach(function (match) {
      var played = match.scoreA != null && match.scoreB != null && match.scoreA !== '' && match.scoreB !== '';
      var a = Number(match.scoreA);
      var b = Number(match.scoreB);
      var aWin = played && isFinite(a) && isFinite(b) && a > b;
      var bWin = played && isFinite(a) && isFinite(b) && b > a;
      var starsCount = Math.max(0, Math.min(5, Number(match.stars) || 0));
      var stars = starsCount ? '<span class="match-stars" aria-label="Важность матча: ' + starsCount + ' из 5">' + '★'.repeat(starsCount) + '</span>' : '';
      var maps = Array.isArray(match.maps) ? match.maps : [];
      var mapsHtml = maps.length ? '<div class="match-maps">' + maps.map(function (map) {
        var mapScore = (map.scoreA != null && map.scoreB != null) ? ' <b>' + esc(map.scoreA) + ' : ' + esc(map.scoreB) + '</b>' : '';
        return '<span class="map-chip">' + imageTag(map.image, map.name || 'Карта', '', false) + esc(map.name || 'Карта') + mapScore + (map.pickedBy ? ' · ' + esc(map.pickedBy) : '') + '</span>';
      }).join('') + '</div>' : '';
      html += '<div class="match-row">' +
        '<div class="match-side ' + (aWin ? 'winner' : (bWin ? 'loser' : '')) + '"><span class="team-mini-logo"><span class="logo-fallback">' + esc(initials(match.teamA, 3)) + '</span></span><span>' + esc(match.teamA || 'Команда A') + '</span></div>' +
        '<div class="match-score-cell">' + (played
          ? '<span class="' + (aWin ? 'win' : 'lose') + '">' + esc(match.scoreA) + '</span><span class="sep">:</span><span class="' + (bWin ? 'win' : 'lose') + '">' + esc(match.scoreB) + '</span>'
          : '<span class="muted">— : —</span>') + '</div>' +
        '<div class="match-side right ' + (bWin ? 'winner' : (aWin ? 'loser' : '')) + '"><span class="team-mini-logo"><span class="logo-fallback">' + esc(initials(match.teamB, 3)) + '</span></span><span>' + esc(match.teamB || 'Команда B') + '</span></div>' +
        '<div class="match-format">' + esc(String(match.format || '').toUpperCase() || '—') + ' ' + stars + '</div>' +
        mapsHtml +
      '</div>';
    });
    return html + '</div>';
  }

  function placesHtml(places) {
    if (!Array.isArray(places) || !places.length) return '';
    return '<div class="places-grid">' + places.map(function (name, index) {
      var place = index + 1;
      var cls = place === 1 ? ' first' : (place === 2 ? ' second' : (place === 3 ? ' third' : ''));
      var suffix = place === 1 ? 'st' : (place === 2 ? 'nd' : (place === 3 ? 'rd' : 'th'));
      var team = teamByName[String(name || '').trim().toLowerCase()];
      return '<div class="place-card' + cls + '">' +
        '<span class="place-num">' + place + suffix + '</span>' +
        (team ? teamLogo(team, 'xs') : '') +
        '<span class="place-name">' + esc(name || '—') + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  function viewTournament(id) {
    var tournament = null;
    for (var i = 0; i < tournaments.length; i++) {
      if (String(tournaments[i].id) === String(id)) { tournament = tournaments[i]; break; }
    }
    if (!tournament) return null;
    var group = statusGroup(tournament.status);
    var places = Array.isArray(tournament.places) ? tournament.places : [];
    var matches = Array.isArray(tournament.matches) ? tournament.matches : [];
    var brackets = Array.isArray(tournament.brackets) ? tournament.brackets.filter(Boolean) : [];
    var mainImage = tournament.banner || tournament.image || '';
    var matchesHtml = tournamentMatchesHtml(tournament);
    var html = '<div class="container">' +
      '<a class="back-link" href="#/tournaments">← Все турниры</a>' +
      '<section class="profile-hero tournament-hero">' +
        '<div class="profile-identity">' +
          '<div><span class="eyebrow">' + esc(regionLabel(tournament.region)) + ' · Турнир EPL League</span>' +
            '<h1>' + esc(tournament.name || 'Турнир EPL League') + '</h1>' +
            '<div class="profile-links"><span class="tour-status-badge ' + group + '">' + esc(statusLabel(tournament.status)) + '</span><span class="tour-region">' + esc(formatDateLong(tournament.date)) + '</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="profile-rank"><span>ПРИЗОВОЙ ФОНД</span><b class="prize-value">' + esc(formatRub(tournament.prize)) + '</b><small>' + esc(statusLabel(tournament.status)) + '</small></div>' +
      '</section>' +
      (mainImage ? '<div class="tournament-banner">' + imageTag(mainImage, tournament.name || 'Турнир', '', true) + '</div>' : '') +
      '<div class="stats-strip profile-stats four mt-14">' +
        '<div class="stat-box"><b>' + esc(regionLabel(tournament.region)) + '</b><span>регион</span></div>' +
        '<div class="stat-box"><b>' + esc(formatDateShort(tournament.date)) + '</b><span>дата проведения</span></div>' +
        '<div class="stat-box"><b>' + matches.length + '</b><span>' + plural(matches.length, 'матч', 'матча', 'матчей') + ' в турнире</span></div>' +
        '<div class="stat-box"><b>' + places.length + '</b><span>' + plural(places.length, 'место', 'места', 'мест') + ' в итоговой таблице</span></div>' +
      '</div>';

    html += '<div class="detail-columns tournament-layout"><div class="content-main">';
    if (places.length) {
      html += '<section class="detail-section"><div class="detail-section-head"><h2>Итоговые места</h2><span>' + places.length + ' ' + plural(places.length, 'участник', 'участника', 'участников') + '</span></div>' + placesHtml(places) + '</section>';
    }
    if (matches.length || tournament.date) {
      html += '<section class="detail-section"><div class="detail-section-head"><h2>Матчи турнира</h2><span>' + matches.length + ' ' + plural(matches.length, 'матч', 'матча', 'матчей') + '</span></div>' +
        (matchesHtml || '<div class="article-note">Сетка и список матчей этого турнира ещё не опубликованы.</div>') + '</section>';
    }
    html += '</div><aside class="content-side">';
    html += '<section class="detail-section"><div class="detail-section-head"><h3>Сводка турнира</h3></div><div class="info-list">' +
      '<div class="info-row"><span>Статус</span><b>' + esc(statusLabel(tournament.status)) + '</b></div>' +
      '<div class="info-row"><span>Дата</span><b>' + esc(formatDateLong(tournament.date)) + '</b></div>' +
      '<div class="info-row"><span>Регион</span><b>' + esc(regionLabel(tournament.region)) + '</b></div>' +
      '<div class="info-row"><span>Призовой фонд</span><b>' + esc(formatRub(tournament.prize)) + '</b></div>' +
      '<div class="info-row"><span>Матчей</span><b>' + matches.length + '</b></div>' +
      '<div class="info-row"><span>Мест в таблице</span><b>' + places.length + '</b></div>' +
    '</div></section>';
    if (brackets.length) {
      html += '<section class="detail-section"><div class="detail-section-head"><h3>Сетка турнира</h3><span>' + brackets.length + '</span></div><div class="bracket-grid">' + brackets.map(function (src, index) {
        var url = mediaUrl(src);
        return '<button class="bracket-thumb" type="button" data-lightbox="' + esc(url) + '" aria-label="Открыть сетку турнира ' + (index + 1) + '"><img src="' + esc(url) + '" alt="Сетка турнира ' + esc(tournament.name || '') + '" loading="lazy" decoding="async" onerror="this.onerror=null;this.style.display=\'none\'"></button>';
      }).join('') + '</div></section>';
    }
    html += '</aside></div></div>';
    return { html: html, nav: 'tournaments', title: (tournament.name || 'Турнир') + ' — EPL League' };
  }

  function regionKeys() {
    var keys = [];
    teams.forEach(function (team) {
      var key = String(team.region || 'other');
      if (keys.indexOf(key) === -1) keys.push(key);
    });
    var preferred = ['europe', 'asia', 'world', 'other'];
    return keys.sort(function (a, b) {
      var ia = preferred.indexOf(a); var ib = preferred.indexOf(b);
      if (ia === -1) ia = 99; if (ib === -1) ib = 99;
      return ia - ib || a.localeCompare(b);
    });
  }

  function filteredTeams() {
    var query = state.teamQuery.trim().toLowerCase();
    return teamsSorted.filter(function (team) {
      if (state.teamRegion !== 'all' && String(team.region || 'other') !== state.teamRegion) return false;
      if (query && String(team.name || '').toLowerCase().indexOf(query) === -1) return false;
      return true;
    });
  }

  function teamRow(team) {
    var rank = worldRankOf(team);
    var rosterCount = Array.isArray(team.roster) ? team.roster.length : 0;
    var topClass = rank <= 3 ? ' top-' + rank : '';
    return '<a class="team-row' + topClass + '" href="#/team/' + esc(encodeURIComponent(team.name)) + '">' +
      '<span class="team-pos">' + pad2(rank) + '</span>' +
      teamLogo(team, 'sm') +
      '<span class="team-main"><strong><span>' + esc(team.name || 'Команда') + '</span>' + verifiedMark(team.verified) + '</strong><small>' + esc(regionLabel(team.region)) + '</small></span>' +
      '<span class="team-row-meta">' + (rosterCount ? rosterCount + ' ' + plural(rosterCount, 'игрок', 'игрока', 'игроков') : 'Состав не указан') + '</span>' +
      '<span class="team-points"><b>' + esc(Number(team.vrs) || 0) + '</b><small>VRS</small></span>' +
      '<span class="row-arrow" aria-hidden="true">→</span>' +
    '</a>';
  }

  function renderTeamList() {
    var box = document.getElementById('teamList');
    var countEl = document.getElementById('teamResultCount');
    if (!box) return;
    var list = filteredTeams();
    if (countEl) countEl.textContent = 'Показано ' + list.length + ' из ' + teamsSorted.length;
    box.innerHTML = list.length ? list.map(teamRow).join('') : emptyState('∅', 'Команды не найдены', 'Попробуйте изменить регион или поисковый запрос.');
  }

  function viewTeams() {
    var keys = regionKeys();
    var html = pageHero('Рейтинг команд', 'Команды EPL League', 'Рейтинг построен по очкам VRS: чем больше очков, тем выше команда. Выберите регион или найдите команду по названию.',
      factChip('Команд в рейтинге', teamsSorted.length) + factChip('Регионов', keys.length) + factChip('Максимум VRS', teamsSorted.length ? Number(teamsSorted[0].vrs) || 0 : 0));
    html += '<section class="section section-tight"><div class="container">' +
      '<div class="toolbar">' +
        '<div class="filter-chips" id="teamFilters" role="group" aria-label="Фильтр команд по региону">' +
          '<button class="filter-chip' + (state.teamRegion === 'all' ? ' active' : '') + '" type="button" data-team-region="all" aria-pressed="' + (state.teamRegion === 'all' ? 'true' : 'false') + '">Все <span>' + teamsSorted.length + '</span></button>' +
          keys.map(function (key) {
            var n = teams.filter(function (t) { return String(t.region || 'other') === key; }).length;
            return '<button class="filter-chip' + (state.teamRegion === key ? ' active' : '') + '" type="button" data-team-region="' + esc(key) + '" aria-pressed="' + (state.teamRegion === key ? 'true' : 'false') + '">' + esc(regionLabel(key === 'other' ? 'other' : key)) + ' <span>' + n + '</span></button>';
          }).join('') +
        '</div>' +
        '<div class="toolbar-right"><span class="toolbar-count" id="teamResultCount"></span><label class="search-box"><input class="search-input" id="teamSearch" type="search" placeholder="Поиск команды…" value="' + esc(state.teamQuery) + '" autocomplete="off" aria-label="Поиск команды"></label></div>' +
      '</div>' +
      '<div class="team-list" id="teamList"></div>' +
    '</div></section>';
    return { html: html, nav: 'teams', title: 'Команды — EPL League' };
  }

  function rankChartHtml(history, label) {
    var points = (Array.isArray(history) ? history : []).map(function (item) {
      if (!item || item.rank == null) return null;
      var t = parseDateValue(item.at);
      var rank = Number(item.rank);
      if (!t || !isFinite(rank)) return null;
      return { t: t.getTime(), rank: rank };
    }).filter(Boolean).sort(function (a, b) { return a.t - b.t; });
    if (points.length > 12) points = points.slice(points.length - 12);
    if (!points.length) return '<div class="chart-empty">История рейтинга пока не сформирована. Данные появятся после обновления рейтинга в редакторе.</div>';
    if (points.length === 1) {
      return '<div class="chart-summary"><b>#' + esc(points[0].rank) + '</b><span>' + esc(label) + ' · ' + esc(formatDateShortTime(points[0].t)) + '</span></div>';
    }
    var W = 340, H = 150, left = 30, right = 14, top = 18, bottom = 28;
    var ranks = points.map(function (p) { return p.rank; });
    var minR = Math.min.apply(null, ranks);
    var maxR = Math.max.apply(null, ranks);
    if (minR === maxR) { minR = Math.max(1, minR - 1); maxR = maxR + 1; }
    function xFn(i) { return left + (i / (points.length - 1)) * (W - left - right); }
    function yFn(rank) { return top + ((rank - minR) / (maxR - minR)) * (H - top - bottom); }
    var coords = points.map(function (p, i) { return [xFn(i), yFn(p.rank)]; });
    var linePoints = coords.map(function (c) { return c[0].toFixed(1) + ',' + c[1].toFixed(1); }).join(' ');
    var areaPath = 'M ' + coords[0][0].toFixed(1) + ' ' + (H - bottom) + ' ' + coords.map(function (c) { return 'L ' + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' ') + ' L ' + coords[coords.length - 1][0].toFixed(1) + ' ' + (H - bottom) + ' Z';
    var dots = coords.map(function (c, i) {
      return '<circle class="chart-dot" cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="' + (i === coords.length - 1 ? 4.4 : 3) + '"></circle>';
    }).join('');
    var grid = [top, (top + H - bottom) / 2, H - bottom].map(function (y) {
      return '<line class="grid-line" x1="' + left + '" y1="' + y.toFixed(1) + '" x2="' + (W - right) + '" y2="' + y.toFixed(1) + '"></line>';
    }).join('');
    return '<div class="chart-box"><svg class="rank-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">' +
      '<defs><linearGradient id="rankFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7c5cff" stop-opacity=".5"></stop><stop offset="100%" stop-color="#7c5cff" stop-opacity="0"></stop></linearGradient></defs>' +
      grid +
      '<path class="chart-area" d="' + areaPath + '"></path>' +
      '<polyline class="chart-line" points="' + linePoints + '"></polyline>' + dots +
      '<text class="chart-label" x="4" y="' + (top + 4) + '">#' + esc(minR) + '</text>' +
      '<text class="chart-label" x="4" y="' + (H - bottom) + '">#' + esc(maxR) + '</text>' +
      '<text class="chart-label" x="' + left + '" y="' + (H - 8) + '">' + esc(formatDateShortTime(points[0].t)) + '</text>' +
      '<text class="chart-label" x="' + (W - right) + '" y="' + (H - 8) + '" text-anchor="end">' + esc(formatDateShortTime(points[points.length - 1].t)) + '</text>' +
    '</svg></div><div class="chart-summary"><b>#' + esc(points[points.length - 1].rank) + '</b><span>' + esc(label) + '</span></div>';
  }

  function ratingsTableHtml(ratings, fallbackTeam) {
    var list = Array.isArray(ratings) ? ratings.filter(Boolean) : [];
    if (!list.length) return '<div class="article-note">Турнирных рейтингов пока нет. Они появятся после добавления статистики в редакторе.</div>';
    return '<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Место</th><th>Турнир</th><th>Команда</th><th>Рейтинг</th></tr></thead><tbody>' +
      list.map(function (row) {
        var value = num(row.rating);
        return '<tr>' +
          '<td class="cell-place">' + esc(row.place != null && row.place !== '' ? row.place : '—') + '</td>' +
          '<td class="cell-event">' + esc(row.tournament || 'Турнир') + '</td>' +
          '<td class="cell-team">' + esc(row.team || fallbackTeam || '—') + '</td>' +
          '<td class="cell-rating ' + rateClass(value) + '">' + esc(formatRating(value)) + '</td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function trophyCardsHtml(trophies) {
    var list = Array.isArray(trophies) ? trophies.filter(Boolean) : [];
    if (!list.length) return '<div class="article-note">Трофеев пока нет. Победы и достижения появятся здесь после добавления в редакторе.</div>';
    return '<div class="trophy-grid">' + list.map(function (trophy) {
      var rosterRaw = Array.isArray(trophy.roster) ? trophy.roster : String(trophy.roster || '').split(/\n|,|;/);
      var roster = rosterRaw.map(function (name) { return String(name || '').trim(); }).filter(Boolean);
      return '<article class="trophy-card">' +
        '<div class="trophy-photo">' + (trophy.photo ? imageTag(trophy.photo, trophy.title || 'Трофей', '', false) : '<span aria-hidden="true">★</span>') + '</div>' +
        '<div class="trophy-meta"><h4>' + esc(trophy.title || 'Трофей') + '</h4>' +
          (roster.length ? '<div class="trophy-roster">' + roster.map(function (name) { return '<span>' + esc(name) + '</span>'; }).join('') + '</div>' : '') +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  function viewTeam(name) {
    var key = String(name || '').trim().toLowerCase();
    var team = teamByName[key];
    if (!team) {
      team = teams.filter(function (t) { return String(t.name || '').toLowerCase() === key; })[0] || null;
    }
    if (!team) return null;
    var rank = worldRankOf(team);
    var regionalRank = regionRankOf(team);
    var rosterIds = Array.isArray(team.roster) ? team.roster : [];
    var rosterPlayers = rosterIds.map(function (id) { return playerById[String(id)] || null; });
    var rosterHtml = rosterPlayers.length
      ? rosterPlayers.map(function (p, index) { return existingPlayerCard(p, false); }).join('')
      : Array.apply(null, Array(Math.max(5, rosterIds.length || 5))).map(function () { return placeholderRosterCard(); }).join('');
    var badges = badgesHtml(team.badges);
    var ratings = Array.isArray(team.ratings) ? team.ratings : [];
    var trophies = Array.isArray(team.trophies) ? team.trophies : [];
    var history = Array.isArray(team.rankHistory) && team.rankHistory.length ? team.rankHistory : (Array.isArray(team.regionRankHistory) ? team.regionRankHistory : []);
    var historyLabel = Array.isArray(team.rankHistory) && team.rankHistory.length ? 'Мировой рейтинг' : 'Рейтинг региона';
    var telegram = safeUrl(team.telegram);
    var html = '<div class="container">' +
      '<a class="back-link" href="#/teams">← К рейтингу команд</a>' +
      '<section class="profile-hero">' +
        '<div class="profile-identity">' +
          teamLogo(team, 'xl', true) +
          '<div><span class="eyebrow">' + esc(regionLabel(team.region)) + ' · Команда</span>' +
            '<h1>' + esc(team.name || 'Команда') + verifiedMark(team.verified) + '</h1>' +
            '<div class="profile-links">' +
              (telegram ? '<a class="text-link" href="' + esc(telegram) + '" target="_blank" rel="noopener noreferrer">Telegram команды ↗</a>' : '') +
              '<span class="tour-region">' + rosterIds.length + ' ' + plural(rosterIds.length, 'игрок', 'игрока', 'игроков') + ' в составе</span>' +
              '<span class="tour-region">' + ratings.length + ' ' + plural(ratings.length, 'турнир', 'турнира', 'турниров') + ' в рейтинге</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="profile-rank"><span>VRS</span><b>' + esc(Number(team.vrs) || 0) + '</b><small>#' + rank + ' в мире · #' + regionalRank + ' в регионе</small></div>' +
      '</section>' +
      '<div class="stats-strip profile-stats five mt-14">' +
        '<div class="stat-box"><b>' + esc(Number(team.vrs) || 0) + '</b><span>VRS</span></div>' +
        '<div class="stat-box"><b>#' + rank + '</b><span>место в мире</span></div>' +
        '<div class="stat-box"><b>#' + regionalRank + '</b><span>место в регионе</span></div>' +
        '<div class="stat-box"><b>' + rosterIds.length + '</b><span>игроков в составе</span></div>' +
        '<div class="stat-box"><b>' + ratings.length + '</b><span>турниров в рейтинге</span></div>' +
      '</div>' +
      '<section class="detail-section detail-block"><div class="detail-section-head"><h2>Состав команды</h2><span>' + rosterIds.length + ' ' + plural(rosterIds.length, 'игрок', 'игрока', 'игроков') + '</span></div><div class="roster-grid">' + rosterHtml + '</div>' +
        (rosterIds.length ? '' : '<p class="panel-sub roster-hint">Состав пока не указан — отображены пустые слоты команды.</p>') +
      '</section>' +
      (badges ? '<section class="detail-section detail-block"><div class="detail-section-head"><h3>Достижения и значки</h3></div>' + badges + '</section>' : '') +
      '<div class="detail-columns">' +
        '<div class="content-main">' +
          '<section class="detail-section"><div class="detail-section-head"><h2>Tournament rating</h2><span>' + ratings.length + '</span></div>' + ratingsTableHtml(ratings, team.name) + '</section>' +
          '<section class="detail-section"><div class="detail-section-head"><h2>Трофеи команды</h2><span>' + trophies.length + '</span></div>' + trophyCardsHtml(trophies) + '</section>' +
        '</div>' +
        '<aside class="content-side">' +
          '<section class="detail-section"><div class="detail-section-head"><h3>Динамика рейтинга</h3></div>' + rankChartHtml(history, historyLabel) + '</section>' +
          '<section class="detail-section"><div class="detail-section-head"><h3>Карточка команды</h3></div><div class="info-list">' +
            '<div class="info-row"><span>Регион</span><b>' + esc(regionLabel(team.region)) + '</b></div>' +
            '<div class="info-row"><span>Мировой рейтинг</span><b>#' + rank + ' из ' + teamsSorted.length + '</b></div>' +
            '<div class="info-row"><span>Рейтинг региона</span><b>#' + regionalRank + ' из ' + regionTeamsOf(team.region).length + '</b></div>' +
            '<div class="info-row"><span>Очки VRS</span><b>' + esc(Number(team.vrs) || 0) + '</b></div>' +
            '<div class="info-row"><span>Турниров в рейтинге</span><b>' + ratings.length + '</b></div>' +
            '<div class="info-row"><span>Трофеев</span><b>' + trophies.length + '</b></div>' +
          '</div></section>' +
        '</aside>' +
      '</div>' +
    '</div>';
    return { html: html, nav: 'teams', title: (team.name || 'Команда') + ' — EPL League' };
  }

  function playerCard(player) {
    var overall = playerOverall(player);
    var tier = ratingTier(overall);
    var linkedTeams = playerTeams(player);
    var teamNames = linkedTeams.map(function (team) { return team.name; }).join(', ');
    var trophiesCount = Array.isArray(player.trophies) ? player.trophies.length : 0;
    return '<a class="player-card" href="#/player/' + esc(encodeURIComponent(player.id)) + '">' +
      '<div class="player-card-top">' +
        playerAvatar(player, 'md', false) +
        '<div class="player-card-info"><strong><span>' + esc(player.name || 'Игрок') + '</span>' + verifiedMark(player.verified) + '</strong><small>' + esc(teamNames || 'Команда не указана') + '</small></div>' +
      '</div>' +
      '<div class="player-card-bottom">' +
        '<span class="player-card-rating ' + (tier.key === 'none' ? '' : 'rating-value-' + tier.key) + '">' + esc(formatRating(overall)) + '</span>' +
        '<span class="player-card-meta">' + (trophiesCount ? trophiesCount + ' ' + plural(trophiesCount, 'трофей', 'трофея', 'трофеев') : 'без трофеев') + '</span>' +
      '</div>' +
    '</a>';
  }

  function rosterTeamsForFilter() {
    return teamsSorted.filter(function (team) {
      return Array.isArray(team.roster) && team.roster.length;
    }).sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'ru'); });
  }

  function filteredPlayers() {
    var query = state.playerQuery.trim().toLowerCase();
    return players.filter(function (player) {
      if (query && String(player.name || '').toLowerCase().indexOf(query) === -1) return false;
      if (state.playerTeam !== 'all') {
        var linked = playerTeams(player);
        var found = linked.some(function (team) { return String(team.name) === String(state.playerTeam); });
        if (!found) return false;
      }
      return true;
    });
  }

  function renderPlayersList() {
    var box = document.getElementById('playersList');
    var countEl = document.getElementById('playersResultCount');
    if (!box) return;
    var list = filteredPlayers();
    if (countEl) countEl.textContent = 'Показано ' + list.length + ' из ' + players.length;
    box.innerHTML = list.length ? '<div class="players-grid">' + list.map(playerCard).join('') + '</div>' : emptyState('∅', 'Игроки не найдены', 'Попробуйте изменить команду или поисковый запрос.');
  }

  function viewPlayers() {
    var filterTeams = rosterTeamsForFilter();
    var withTeams = players.filter(function (p) { return playerTeams(p).length > 0; }).length;
    var html = pageHero('Профили игроков', 'Игроки EPL League', 'Профили игроков, средний рейтинг, турнирные результаты и трофеи. Найдите игрока по нику или выберите команду.',
      factChip('Профилей', players.length) + factChip('С командами', withTeams) + factChip('Команд с составами', filterTeams.length));
    html += '<section class="section section-tight"><div class="container">' +
      '<div class="toolbar">' +
        '<div class="toolbar-right">' +
          '<select class="form-select" id="playerTeamFilter" aria-label="Фильтр игроков по команде">' +
            '<option value="all">Все команды</option>' +
            filterTeams.map(function (team) {
              return '<option value="' + esc(team.name) + '"' + (state.playerTeam === team.name ? ' selected' : '') + '>' + esc(team.name) + '</option>';
            }).join('') +
          '</select>' +
          '<label class="search-box"><input class="search-input" id="playerSearch" type="search" placeholder="Поиск игрока по нику…" value="' + esc(state.playerQuery) + '" autocomplete="off" aria-label="Поиск игрока"></label>' +
        '</div>' +
        '<span class="toolbar-count" id="playersResultCount"></span>' +
      '</div>' +
      '<div id="playersList"></div>' +
    '</div></section>';
    return { html: html, nav: 'players', title: 'Игроки — EPL League' };
  }

  function ratingGaugeHtml(overall) {
    var tier = ratingTier(overall);
    var fill = overall === null ? 0 : Math.max(0, Math.min(100, (overall / 3) * 100));
    return '<div class="rating-gauge tier-' + tier.key + '" role="img" aria-label="' + esc(tier.label + ' ' + formatRating(overall) + ' из шкалы 3.0') + '">' +
      '<svg viewBox="0 0 240 136" aria-hidden="true">' +
        '<path class="gauge-track" d="M 20 120 A 100 100 0 0 1 220 120" pathLength="100"></path>' +
        '<path class="gauge-fill" d="M 20 120 A 100 100 0 0 1 220 120" pathLength="100" stroke-dasharray="' + fill.toFixed(2) + ' 100"></path>' +
      '</svg>' +
      '<div class="gauge-center"><span class="gauge-tier">' + esc(tier.label) + '</span><b class="gauge-value">' + esc(formatRating(overall)) + '</b><span class="gauge-scale">RATING 3.0</span></div>' +
    '</div>';
  }

  function tierDescription(tier) {
    return {
      low: 'Рейтинг ниже базового уровня',
      average: 'Базовый уровень рейтинга',
      good: 'Уверенный уровень рейтинга',
      elite: 'Элитный уровень рейтинга',
      none: 'Рейтинг ещё не рассчитан'
    }[tier.key] || 'Рейтинг игрока';
  }

  function viewPlayer(id) {
    var lookup = String(id == null ? '' : id);
    var player = playerById[lookup];
    if (!player) {
      player = players.filter(function (p) { return String(p.name || '').toLowerCase() === lookup.toLowerCase(); })[0] || null;
    }
    if (!player) return null;
    var linkedTeams = playerTeams(player);
    var overall = playerOverall(player);
    var tier = ratingTier(overall);
    var ratings = Array.isArray(player.ratings) ? player.ratings.filter(Boolean) : [];
    var trophies = Array.isArray(player.trophies) ? player.trophies.filter(Boolean) : [];
    var badges = badgesHtml(player.badges);
    var fallbackTeam = linkedTeams.length ? linkedTeams[0].name : '';
    var teamChips = linkedTeams.length
      ? linkedTeams.map(function (team) {
          return '<a class="team-chip" href="#/team/' + esc(encodeURIComponent(team.name)) + '">' + teamLogo(team, 'xs') + esc(team.name) + '</a>';
        }).join('')
      : '<span class="team-chip">Команда не указана</span>';
    var teamInfoHtml = linkedTeams.length
      ? linkedTeams.map(function (team) {
          return '<a class="info-row" href="#/team/' + esc(encodeURIComponent(team.name)) + '"><span>Команда</span><b>' + esc(team.name) + ' →</b></a>';
        }).join('')
      : '<div class="info-row"><span>Команда</span><b>Не указана</b></div>';
    var html = '<div class="container">' +
      '<a class="back-link" href="#/players">← Ко всем игрокам</a>' +
      '<section class="player-hero">' +
        '<div class="player-hero-info">' +
          playerAvatar(player, 'xl', true) +
          '<div><span class="eyebrow">Профиль игрока · EPL League</span>' +
            '<h1>' + esc(player.name || 'Игрок') + verifiedMark(player.verified) + '</h1>' +
            '<div class="hero-chips">' + teamChips +
              '<span class="team-chip">' + (trophies.length ? trophies.length + ' ' + plural(trophies.length, 'трофей', 'трофея', 'трофеев') : 'Без трофеев') + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        ratingGaugeHtml(overall) +
      '</section>' +
      '<div class="stats-strip profile-stats four mt-14">' +
        '<div class="stat-box"><b>' + esc(formatRating(overall)) + '</b><span>средний рейтинг</span><em>' + esc(tier.label) + '</em></div>' +
        '<div class="stat-box"><b>' + ratings.length + '</b><span>' + plural(ratings.length, 'турнир', 'турнира', 'турниров') + ' в рейтинге</span></div>' +
        '<div class="stat-box"><b>' + trophies.length + '</b><span>' + plural(trophies.length, 'трофей', 'трофея', 'трофеев') + '</span></div>' +
        '<div class="stat-box"><b>' + linkedTeams.length + '</b><span>' + plural(linkedTeams.length, 'команда', 'команды', 'команд') + '</span></div>' +
      '</div>' +
      (badges ? '<section class="detail-section detail-block"><div class="detail-section-head"><h3>Достижения и значки</h3></div>' + badges + '</section>' : '') +
      '<div class="detail-columns">' +
        '<div class="content-main">' +
          '<section class="detail-section"><div class="detail-section-head"><h2>Tournament rating</h2><span>' + ratings.length + '</span></div>' + ratingsTableHtml(ratings, fallbackTeam) + '</section>' +
          '<section class="detail-section"><div class="detail-section-head"><h2>Трофеи игрока</h2><span>' + trophies.length + '</span></div>' + trophyCardsHtml(trophies) + '</section>' +
        '</div>' +
        '<aside class="content-side">' +
          '<section class="detail-section"><div class="detail-section-head"><h3>Рейтинг игрока</h3></div>' +
            '<div class="player-summary-rating tier-text-' + tier.key + '"><b>' + esc(formatRating(overall)) + '</b><span>' + esc(tier.label) + '</span></div>' +
            '<p class="panel-sub">' + esc(tierDescription(tier)) + '. Шкала рейтинга — 3.0, значение рассчитано как среднее по турнирным рейтингам игрока.</p>' +
            '<div class="info-list">' +
              '<div class="info-row"><span>Турниров в рейтинге</span><b>' + ratings.length + '</b></div>' +
              '<div class="info-row"><span>Трофеев</span><b>' + trophies.length + '</b></div>' +
              '<div class="info-row"><span>Команд</span><b>' + linkedTeams.length + '</b></div>' +
            '</div>' +
          '</section>' +
          '<section class="detail-section"><div class="detail-section-head"><h3>Команды игрока</h3></div><div class="info-list">' + teamInfoHtml + '</div></section>' +
        '</aside>' +
      '</div>' +
    '</div>';
    return { html: html, nav: 'players', title: (player.name || 'Игрок') + ' — EPL League' };
  }

  function newsCard(item) {
    var title = item.title || 'Новость EPL League';
    var date = parseDateValue(item.publishedAt);
    var textExcerpt = excerpt(item.text || '', 150);
    var cover = imageTag(item.image, title, '', false);
    return '<a class="news-card" href="#/news/' + esc(encodeURIComponent(item.id)) + '">' +
      '<div class="news-cover"><span class="news-cover-fallback" aria-hidden="true">EPL</span>' + cover + '</div>' +
      '<div class="news-body">' +
        '<div class="news-meta"><span class="news-source">' + (item.source === 'telegram' ? 'Telegram' : 'EPL League') + '</span>' + (date ? '<time datetime="' + esc(item.publishedAt) + '">' + esc(formatDateLong(item.publishedAt)) + '</time>' : '') + '</div>' +
        '<h3>' + esc(title) + '</h3>' +
        (textExcerpt ? '<p class="news-excerpt">' + esc(textExcerpt) + '</p>' : '') +
        '<span class="news-more">Читать публикацию →</span>' +
      '</div>' +
    '</a>';
  }

  function filteredNews() {
    var query = state.newsQuery.trim().toLowerCase();
    return newsOrdered().filter(function (item) {
      if (!query) return true;
      return (String(item.title || '') + ' ' + String(item.text || '')).toLowerCase().indexOf(query) !== -1;
    });
  }

  function renderNewsList() {
    var box = document.getElementById('newsList');
    var countEl = document.getElementById('newsResultCount');
    if (!box) return;
    var list = filteredNews();
    if (countEl) countEl.textContent = 'Показано ' + list.length + ' из ' + news.length;
    box.innerHTML = list.length ? '<div class="news-grid">' + list.map(newsCard).join('') + '</div>' : emptyState('∅', 'Новости не найдены', 'Попробуйте изменить поисковый запрос.');
  }

  function viewNews() {
    var html = pageHero('Медиа', 'Новости EPL League', 'Анонсы турниров, результаты матчей и обновления лиги из официальных источников EPL League.',
      factChip('Публикаций', news.length) + factChip('Источник', 'Telegram EPL League'));
    html += '<section class="section section-tight"><div class="container">' +
      '<div class="toolbar">' +
        '<div class="toolbar-right">' +
          '<label class="search-box"><input class="search-input" id="newsSearch" type="search" placeholder="Поиск по новостям…" value="' + esc(state.newsQuery) + '" autocomplete="off" aria-label="Поиск по новостям"></label>' +
        '</div>' +
        '<span class="toolbar-count" id="newsResultCount"></span>' +
      '</div>' +
      '<div id="newsList"></div>' +
    '</div></section>';
    return { html: html, nav: 'news', title: 'Новости — EPL League' };
  }

  function viewNewsDetail(id) {
    var item = news.filter(function (n) { return String(n.id) === String(id); })[0];
    if (!item) {
      item = news.filter(function (n) {
        return String(n.postId || '') === String(id) || String(n.url || '') === String(id);
      })[0];
    }
    if (!item) return null;
    var title = item.title || 'Новость EPL League';
    var date = parseDateValue(item.publishedAt);
    var body = paragraphsHtml(item.text || '');
    var external = safeUrl(item.url);
    var cover = imageTag(item.image, title, '', true);
    var related = newsOrdered().filter(function (n) { return String(n.id) !== String(item.id); }).slice(0, 3);
    var html = '<div class="container narrow-container">' +
      '<a class="back-link" href="#/news">← Все новости</a>' +
      '<article class="article-card">' +
        '<div class="article-head">' +
          '<div class="article-meta"><span>' + (item.source === 'telegram' ? 'Telegram' : 'EPL League') + '</span>' + (date ? '<span>' + esc(formatDateLong(item.publishedAt)) + '</span>' : '') + (item.postId ? '<span>№ ' + esc(item.postId) + '</span>' : '') + '</div>' +
          '<h1 class="article-title">' + esc(title) + '</h1>' +
        '</div>' +
        (cover ? '<div class="article-cover">' + cover + '</div>' : '') +
        '<div class="article-body">' + (body || '<div class="article-note">Текст публикации недоступен. Полная версия материала доступна в официальном Telegram-канале EPL League.</div>') + '</div>' +
        (external ? '<div class="article-footer"><small>Источник: официальный канал EPL League</small><a class="btn btn-primary" href="' + esc(external) + '" target="_blank" rel="noopener noreferrer">Открыть в Telegram ↗</a></div>' : '') +
      '</article>' +
      (related.length ? '<section class="related-news"><div class="section-head"><div><h2>Другие новости</h2><p>Свежие публикации EPL League.</p></div><a class="section-link" href="#/news">Все новости →</a></div><div class="news-grid">' + related.map(newsCard).join('') + '</div></section>' : '') +
    '</div>';
    return { html: html, nav: 'news', title: title + ' — EPL League' };
  }

  function viewHallOfFame() {
    var html = pageHero('Зал славы', 'Hall of Fame', 'Победители EPL MAJOR и легенды EPL League. Здесь собраны команды и составы, которые оставили свой след в истории лиги.',
      factChip('Записей в зале славы', hof.length));
    html += '<section class="section section-tight"><div class="container">';
    html += '<div class="hof-intro-card"><div class="hof-intro-icon" aria-hidden="true">★</div><div><h2>' + (hof.length ? 'Легенды EPL League' : 'Зал славы пока пуст') + '</h2><p>' + (hof.length ? 'Победители EPL MAJOR, их составы и турнирные достижения.' : 'Первые лауреаты появятся здесь после завершения EPL MAJOR — раздел автоматически синхронизируется с данными мини-аппа.') + '</p></div></div>';
    if (hof.length) {
      html += '<div class="hof-grid">' + hof.map(function (item) {
        var rosterRaw = Array.isArray(item.roster) ? item.roster : String(item.roster || '').split(/[\n,;]+/);
        var roster = rosterRaw.map(function (name) { return String(name || '').trim(); }).filter(Boolean);
        var shield = imageTag(item.shield, item.tournament || 'Hall of Fame', '', false);
        return '<article class="hof-card">' +
          '<div class="hof-shield">' + (shield || '<span aria-hidden="true">' + esc(initials(item.tournament || item.team || 'HOF', 2)) + '</span>') + '</div>' +
          '<div class="hof-info"><h3>' + esc(item.tournament || 'EPL MAJOR') + '</h3>' +
            (item.team ? '<span class="hof-team">' + esc(item.team) + '</span>' : '') +
            '<span class="hof-roster-label">Состав</span>' +
            '<ul class="hof-roster-list">' + (roster.length ? roster.map(function (name) { return '<li>' + esc(name) + '</li>'; }).join('') : '<li class="empty">Состав не указан</li>') + '</ul>' +
          '</div>' +
        '</article>';
      }).join('') + '</div>';
    } else {
      html += '<div class="mt-14">' + emptyState('★', 'Записей пока нет', 'Hall of Fame заполняется из редактора: добавьте турнир, команду, состав и щит победителя — они появятся на этой странице.') + '</div>';
    }
    html += '</div></section>';
    return { html: html, nav: 'hall-of-fame', title: 'Hall of Fame — EPL League' };
  }

  function normalizeAwardSections(raw) {
    var list = Array.isArray(raw) ? raw : [];
    return list.map(function (item, index) {
      if (typeof item === 'string') {
        var text = item.trim();
        return text ? { id: 'section-' + (index + 1), title: text, description: '', winners: [], nominees: [] } : null;
      }
      if (!item || typeof item !== 'object') return null;
      var title = String(item.title || item.name || '').trim();
      if (!title) return null;
      function names(source) {
        var arr = Array.isArray(source) ? source : (source ? [source] : []);
        return arr.map(function (entry) {
          if (typeof entry === 'string') return entry.trim();
          if (entry && typeof entry === 'object') return String(entry.name || entry.title || entry.label || entry.team || entry.player || '').trim();
          return '';
        }).filter(Boolean);
      }
      return {
        id: String(item.id || ('section-' + (index + 1))),
        title: title,
        description: String(item.description || item.text || '').trim(),
        winners: names(item.winners || item.winner),
        nominees: names(item.nominees || item.nominee)
      };
    }).filter(Boolean);
  }

  function normalizeAwardYears(rawYears, legacySections) {
    var source = Array.isArray(rawYears) ? rawYears.slice() : [];
    if (!source.length && Array.isArray(legacySections) && legacySections.length) {
      source = [{ year: 'all', sections: legacySections }];
    }
    return source.map(function (item, index) {
      if (typeof item === 'string') {
        return { id: 'year-' + (index + 1), year: item.trim(), sections: [] };
      }
      if (!item || typeof item !== 'object') return null;
      var year = String(item.year != null ? item.year : (item.title || item.name || '')).trim();
      var sections = normalizeAwardSections(item.sections || item.nominations);
      if (!year && !sections.length) return null;
      return { id: String(item.id || ('year-' + (index + 1))), year: year || 'all', sections: sections };
    }).filter(Boolean);
  }

  function findAwardYear(ref) {
    var key = String(ref == null ? '' : ref).trim().toLowerCase();
    return awardYears.filter(function (year) {
      return String(year.year).toLowerCase() === key || String(year.id).toLowerCase() === key || (key === 'all' && String(year.year) === 'all');
    })[0] || null;
  }

  function viewAwards() {
    var html = pageHero('Награды лиги', 'EPL AWARDS', 'Ежегодные награды EPL League. Выберите год, чтобы открыть номинации и узнать лауреатов.',
      factChip('Лет в архиве', awardYears.length) + factChip('Номинаций', awardYears.reduce(function (sum, year) { return sum + year.sections.length; }, 0)));
    html += '<section class="section section-tight"><div class="container">';
    if (awardYears.length) {
      html += '<div class="awards-year-grid">' + awardYears.slice().sort(function (a, b) { return Number(b.year) - Number(a.year) || String(b.year).localeCompare(String(a.year)); }).map(function (year) {
        return '<a class="award-year-card" href="#/awards/' + esc(encodeURIComponent(year.year)) + '">' +
          '<span class="eyebrow">EPL AWARDS</span>' +
          '<span class="award-year-num">' + esc(year.year) + '</span>' +
          '<span class="award-year-body"><b>' + esc(year.sections.length + ' ' + plural(year.sections.length, 'номинация', 'номинации', 'номинаций')) + '</b><span>Открыть номинации →</span></span>' +
        '</a>';
      }).join('') + '</div>';
    } else {
      html += emptyState('★', 'EPL AWARDS пока не заполнены', 'Добавьте год и номинации в редакторе — они появятся на этой странице.');
    }
    html += '</div></section>';
    return { html: html, nav: 'awards', title: 'EPL AWARDS — EPL League' };
  }

  function viewAwardYear(ref) {
    var year = findAwardYear(ref);
    if (!year) return null;
    var html = '<div class="container"><a class="back-link" href="#/awards">← Все годы EPL AWARDS</a></div>' +
      pageHero('EPL AWARDS · ' + year.year, 'EPL AWARDS ' + year.year, 'Номинации и лауреаты ежегодной премии EPL League. Откройте номинацию, чтобы прочитать описание и увидеть лауреатов.',
        factChip('Номинаций', year.sections.length) + factChip('Год', year.year)) +
      '<section class="section section-tight"><div class="container">';
    if (year.sections.length) {
      html += '<div class="awards-list">' + year.sections.map(function (section, index) {
        return '<a class="award-section-card" href="#/awards/' + esc(encodeURIComponent(year.year)) + '/' + esc(encodeURIComponent(section.id)) + '">' +
          '<span class="award-index">' + pad2(index + 1) + '</span>' +
          '<div class="award-body"><h3>' + esc(section.title) + '</h3>' + (section.description ? '<p>' + esc(section.description) + '</p>' : '') + '</div>' +
          '<span class="award-arrow" aria-hidden="true">→</span>' +
        '</a>';
      }).join('') + '</div>';
    } else {
      html += emptyState('★', 'Номинаций пока нет', 'В этом году ещё не добавлено ни одной номинации.');
    }
    html += '</div></section>';
    return { html: html, nav: 'awards', title: 'EPL AWARDS ' + year.year + ' — EPL League' };
  }

  function viewAwardSection(yearRef, sectionId) {
    var year = findAwardYear(yearRef);
    if (!year) return null;
    var index = -1;
    year.sections.forEach(function (section, i) {
      if (index === -1 && String(section.id).toLowerCase() === String(sectionId).toLowerCase()) index = i;
    });
    var byIndex = Number(sectionId);
    if (index === -1 && isFinite(byIndex) && byIndex >= 1 && byIndex <= year.sections.length) index = byIndex - 1;
    if (index === -1) return null;
    var section = year.sections[index];
    var laureates = section.winners.length ? section.winners : (section.nominees.length ? section.nominees : []);
    var laureatesLabel = section.winners.length ? 'Лауреаты номинации' : (section.nominees.length ? 'Номинанты' : 'Лауреат номинации');
    var html = '<div class="container narrow-container">' +
      '<a class="back-link" href="#/awards/' + esc(encodeURIComponent(year.year)) + '">← EPL AWARDS ' + esc(year.year) + '</a>' +
      '<section class="award-detail-hero" data-year="' + esc(year.year) + '">' +
        '<span class="award-index">' + pad2(index + 1) + '</span>' +
        '<span class="eyebrow">EPL AWARDS · ' + esc(year.year) + '</span>' +
        '<h1>' + esc(section.title) + '</h1>' +
        '<p>' + esc(section.description || 'Описание номинации пока не заполнено.') + '</p>' +
      '</section>' +
      '<section class="award-winner-box"><h2>' + esc(laureatesLabel) + '</h2>' +
        (laureates.length
          ? '<div class="award-winner-list">' + laureates.map(function (name) { return '<span class="award-winner-chip">★ ' + esc(name) + '</span>'; }).join('') + '</div>'
          : '<p>Лауреат этой номинации ещё не объявлен. Информация появится здесь после публикации итогов в редакторе.</p>') +
      '</section>' +
      '<div class="award-nav-row">' + year.sections.map(function (item, i) {
        if (i === index) return '';
        return '<a class="filter-chip" href="#/awards/' + esc(encodeURIComponent(year.year)) + '/' + esc(encodeURIComponent(item.id)) + '">' + esc(item.title) + '</a>';
      }).join('') + '</div>' +
    '</div>';
    return { html: html, nav: 'awards', title: section.title + ' — EPL AWARDS ' + year.year };
  }

  function viewNotFound() {
    return {
      html: '<section class="not-found"><div class="container"><div class="not-found-code">404</div><h1>Страница не найдена</h1><p>Возможно, ссылка устарела или турнир, команда либо публикация были удалены из данных EPL League.</p><a class="btn btn-primary" href="#/home">Вернуться на главную →</a></div></section>',
      nav: '',
      title: 'Страница не найдена — EPL League'
    };
  }

  function setActiveNav(root) {
    var links = document.querySelectorAll('.site-nav a[data-nav]');
    Array.prototype.forEach.call(links, function (link) {
      var active = link.getAttribute('data-nav') === root;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function closeMenu() {
    var nav = document.getElementById('siteNav');
    var toggle = document.getElementById('menuToggle');
    if (!nav || !toggle) return;
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Открыть меню');
    toggle.textContent = '☰';
  }

  function openLightbox(src) {
    var box = document.getElementById('lightbox');
    var image = document.getElementById('lightboxImage');
    if (!box || !image || !src) return;
    image.src = src;
    image.alt = 'Увеличенное изображение турнира';
    box.hidden = false;
    document.body.classList.add('no-scroll');
  }

  function closeLightbox() {
    var box = document.getElementById('lightbox');
    var image = document.getElementById('lightboxImage');
    if (!box) return;
    box.hidden = true;
    if (image) image.removeAttribute('src');
    document.body.classList.remove('no-scroll');
  }

  function syncTourFilters() {
    var box = document.getElementById('tourFilters');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[data-tour-status]'), function (button) {
      var active = button.getAttribute('data-tour-status') === state.tourStatus;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncTeamFilters() {
    var box = document.getElementById('teamFilters');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[data-team-region]'), function (button) {
      var active = button.getAttribute('data-team-region') === state.teamRegion;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function parseRoute() {
    var raw = String(window.location.hash || '').replace(/^#\/?/, '');
    return raw.split('/').filter(Boolean).map(function (segment) {
      try { return decodeURIComponent(segment); } catch (error) { return segment; }
    });
  }

  function route() {
    var segments = parseRoute();
    var name = segments[0] || 'home';
    var view = null;
    if (name === 'home') {
      view = viewHome();
    } else if (name === 'tournaments') {
      view = viewTournaments();
    } else if (name === 'tournament') {
      view = viewTournament(segments[1]);
    } else if (name === 'teams') {
      view = viewTeams();
    } else if (name === 'team') {
      view = viewTeam(segments.slice(1).join('/'));
    } else if (name === 'players') {
      view = viewPlayers();
    } else if (name === 'player') {
      view = viewPlayer(segments.slice(1).join('/'));
    } else if (name === 'news') {
      view = segments.length >= 2 ? viewNewsDetail(segments.slice(1).join('/')) : viewNews();
    } else if (name === 'news-detail') {
      view = viewNewsDetail(segments.slice(1).join('/'));
    } else if (name === 'hall-of-fame') {
      view = viewHallOfFame();
    } else if (name === 'awards') {
      if (segments.length >= 3) view = viewAwardSection(segments[1], segments[2]);
      else if (segments.length === 2) view = viewAwardYear(segments[1]);
      else view = viewAwards();
    }
    if (!view) view = viewNotFound();
    if (app) app.innerHTML = view.html;
    document.title = view.title;
    setActiveNav(view.nav);
    closeMenu();
    closeLightbox();
    try { window.scrollTo(0, 0); } catch (error) { /* ignore scroll errors */ }
    if (name === 'tournaments') renderTournamentsList();
    if (name === 'teams') renderTeamList();
    if (name === 'players') renderPlayersList();
    if (name === 'news') renderNewsList();
  }

  function initFooter() {
    var updated = document.getElementById('footerUpdated');
    if (!updated) return;
    var label = formatUpdated(DATA.updatedAt);
    updated.textContent = label ? 'Данные обновлены: ' + label + ' · синхронизированы с мини-аппом' : 'Данные EPL League синхронизируются с мини-аппом';
  }

  function init() {
    initFooter();
    var toggle = document.getElementById('menuToggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var nav = document.getElementById('siteNav');
        if (!nav) return;
        var opened = nav.classList.toggle('open');
        toggle.setAttribute('aria-expanded', opened ? 'true' : 'false');
        toggle.setAttribute('aria-label', opened ? 'Закрыть меню' : 'Открыть меню');
        toggle.textContent = opened ? '×' : '☰';
      });
    }

    document.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var navLink = target.closest('#siteNav a');
      if (navLink) { closeMenu(); }
      var tourButton = target.closest('[data-tour-status]');
      if (tourButton) {
        state.tourStatus = tourButton.getAttribute('data-tour-status') || 'all';
        syncTourFilters();
        renderTournamentsList();
        return;
      }
      var regionButton = target.closest('[data-team-region]');
      if (regionButton) {
        state.teamRegion = regionButton.getAttribute('data-team-region') || 'all';
        syncTeamFilters();
        renderTeamList();
        return;
      }
      var lightboxButton = target.closest('[data-lightbox]');
      if (lightboxButton) {
        openLightbox(lightboxButton.getAttribute('data-lightbox'));
        return;
      }
      if (target.id === 'lightboxClose' || (target.id === 'lightbox')) {
        closeLightbox();
      }
    });

    document.addEventListener('input', function (event) {
      var target = event.target;
      if (!target || !target.id) return;
      if (target.id === 'tourSearch') { state.tourQuery = target.value || ''; renderTournamentsList(); }
      else if (target.id === 'teamSearch') { state.teamQuery = target.value || ''; renderTeamList(); }
      else if (target.id === 'playerSearch') { state.playerQuery = target.value || ''; renderPlayersList(); }
      else if (target.id === 'newsSearch') { state.newsQuery = target.value || ''; renderNewsList(); }
    });

    document.addEventListener('change', function (event) {
      var target = event.target;
      if (!target || !target.id) return;
      if (target.id === 'playerTeamFilter') {
        state.playerTeam = target.value || 'all';
        renderPlayersList();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeLightbox();
        closeMenu();
      }
    });

    window.addEventListener('hashchange', route);
    route();
  }

  init();
})();
