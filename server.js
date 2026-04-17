const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const INDEX_SYMBOLS = [
  { symbol: '^spx', name: 'S&P 500' },
  { symbol: '^dji', name: 'Dow Jones' },
  { symbol: '^ndq', name: 'NASDAQ 100' },
  { symbol: '^kospi', name: 'KOSPI' },
];

const WATCHLIST_SYMBOLS = [
  { symbol: 'aapl.us', name: 'Apple' },
  { symbol: 'msft.us', name: 'Microsoft' },
  { symbol: 'nvda.us', name: 'NVIDIA' },
  { symbol: 'tsla.us', name: 'Tesla' },
  { symbol: 'amzn.us', name: 'Amazon' },
  { symbol: 'googl.us', name: 'Alphabet' },
];

const CACHE_TTL_MS = 60 * 1000;
const cache = {
  at: 0,
  data: null,
};

const GURU_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const guruCache = new Map();

const SEC_HEADERS = {
  'User-Agent': 'RoketMarkets/1.0 (contact: hello@roket.local)',
  Accept: 'application/json,text/plain,*/*',
};

const GURUS = {
  buffett: { name: 'Warren Buffett (Berkshire)', cik: '1067983' },
  dalio: { name: 'Ray Dalio (Bridgewater)', cik: '1350694' },
  burry: { name: 'Michael Burry (Scion)', cik: '1649339' },
};

const symbolHistory = new Map();

app.use(express.static(__dirname));

function padCik(cik) {
  return String(cik).padStart(10, '0');
}

function stripCik(cik) {
  return String(Number(cik));
}

function decodeXmlEntities(text) {
  return String(text)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function fetchStooqQuote(symbol, name) {
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(symbol)}&f=sd2t2ohlcv&h&e=json`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`stooq failed: ${symbol}`);
  }

  const payload = await response.json();
  const row = payload.symbols?.[0];

  if (!row || !row.close) {
    throw new Error(`stooq malformed: ${symbol}`);
  }

  const open = toNumber(row.open);
  const close = toNumber(row.close);
  const dayChange = close - open;
  const dayChangePct = open ? (dayChange / open) * 100 : 0;

  const key = row.symbol || symbol.toUpperCase();
  const existing = symbolHistory.get(key) || [open, lowFallback(open, close), highFallback(open, close), close];
  const previous = existing[existing.length - 1];
  if (previous !== close) {
    existing.push(close);
  }
  const sparkline = existing.slice(-24);
  symbolHistory.set(key, sparkline);

  return {
    name,
    symbol: row.symbol,
    open,
    high: toNumber(row.high),
    low: toNumber(row.low),
    close,
    dayChange,
    dayChangePct,
    sparkline,
    date: row.date,
    time: row.time,
  };
}

function parseTag(block, tag) {
  const match = new RegExp(`<(?:\\w+:)?${tag}>([\\s\\S]*?)<\\/(?:\\w+:)?${tag}>`, 'i').exec(block);
  return decodeXmlEntities(match?.[1]?.trim() || '');
}

function parse13fXml(xmlText) {
  const rows = [];
  const blockRegex = /<(?:\w+:)?infoTable>([\s\S]*?)<\/(?:\w+:)?infoTable>/gi;
  let match = blockRegex.exec(xmlText);

  while (match) {
    const block = match[1];
    const issuer = parseTag(block, 'nameOfIssuer');
    const cusip = parseTag(block, 'cusip');
    const value = toNumber(parseTag(block, 'value'));
    const shares = toNumber(parseTag(block, 'sshPrnamt'));

    if (issuer && value > 0) {
      rows.push({ issuer, cusip, value, shares });
    }

    match = blockRegex.exec(xmlText);
  }

  const aggregated = new Map();
  rows.forEach((row) => {
    const key = `${row.issuer}|${row.cusip}`;
    const prev = aggregated.get(key) || { issuer: row.issuer, cusip: row.cusip, value: 0, shares: 0 };
    prev.value += row.value;
    prev.shares += row.shares;
    aggregated.set(key, prev);
  });

  return [...aggregated.values()].sort((a, b) => b.value - a.value);
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: SEC_HEADERS });
  if (!response.ok) {
    throw new Error(`request failed: ${url}`);
  }
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url, { headers: SEC_HEADERS });
  if (!response.ok) {
    throw new Error(`request failed: ${url}`);
  }
  return response.text();
}

function pickLatest13fFilings(submissionJson, count = 2) {
  const recent = submissionJson?.filings?.recent;
  if (!recent?.form) return [];

  const picks = [];
  for (let i = 0; i < recent.form.length; i += 1) {
    const form = recent.form[i];
    if (!String(form).startsWith('13F-HR')) continue;

    picks.push({
      form,
      filingDate: recent.filingDate[i],
      accessionNumber: recent.accessionNumber[i],
      primaryDocument: recent.primaryDocument[i],
    });

    if (picks.length >= count) break;
  }

  return picks;
}

async function fetchInfoTableXml(cik, accessionNumber, primaryDocument) {
  const accessionNoDash = accessionNumber.replace(/-/g, '');
  const base = `https://www.sec.gov/Archives/edgar/data/${stripCik(cik)}/${accessionNoDash}`;
  const indexJson = await fetchJson(`${base}/index.json`);
  const items = Array.isArray(indexJson?.directory?.item) ? indexJson.directory.item : [];

  const names = items.map((item) => item.name);
  const candidate =
    names.find((name) => /infotable/i.test(name)) ||
    names.find((name) => /\.xml$/i.test(name) && !/primary_doc\.xml$/i.test(name)) ||
    primaryDocument;

  if (!candidate) {
    throw new Error(`no xml candidate: ${accessionNumber}`);
  }

  return fetchText(`${base}/${candidate}`);
}

function buildPreviousMap(rows) {
  const map = new Map();
  rows.forEach((row) => {
    map.set(`${row.issuer}|${row.cusip}`, row);
  });
  return map;
}

async function fetchGuruPortfolio(guruKey) {
  const guru = GURUS[guruKey];
  if (!guru) {
    throw new Error('unsupported guru');
  }

  const cached = guruCache.get(guruKey);
  if (cached && Date.now() - cached.at < GURU_CACHE_TTL_MS) {
    return cached.data;
  }

  const submissionsUrl = `https://data.sec.gov/submissions/CIK${padCik(guru.cik)}.json`;
  const submissions = await fetchJson(submissionsUrl);
  const filings = pickLatest13fFilings(submissions, 2);

  if (filings.length < 1) {
    throw new Error('13F filing not found');
  }

  const currentFiling = filings[0];
  const previousFiling = filings[1];

  const [currentXml, previousXml] = await Promise.all([
    fetchInfoTableXml(guru.cik, currentFiling.accessionNumber, currentFiling.primaryDocument),
    previousFiling
      ? fetchInfoTableXml(guru.cik, previousFiling.accessionNumber, previousFiling.primaryDocument)
      : Promise.resolve(''),
  ]);

  const currentRows = parse13fXml(currentXml);
  const previousRows = previousXml ? parse13fXml(previousXml) : [];
  const previousMap = buildPreviousMap(previousRows);

  const totalValue = currentRows.reduce((sum, row) => sum + row.value, 0);
  const topHoldings = currentRows.slice(0, 10).map((row) => {
    const key = `${row.issuer}|${row.cusip}`;
    const prev = previousMap.get(key);
    const changePct = prev && prev.value > 0 ? ((row.value - prev.value) / prev.value) * 100 : null;

    return {
      issuer: row.issuer,
      cusip: row.cusip,
      value: row.value,
      shares: row.shares,
      weightPct: totalValue > 0 ? (row.value / totalValue) * 100 : 0,
      changePct,
    };
  });

  const result = {
    guru: guru.name,
    cik: padCik(guru.cik),
    asOfDate: currentFiling.filingDate,
    previousAsOfDate: previousFiling?.filingDate || null,
    filings: {
      current: currentFiling.accessionNumber,
      previous: previousFiling?.accessionNumber || null,
    },
    topHoldings,
    note: '13F 공시는 분기 데이터이며 보고 시차가 있습니다.',
  };

  guruCache.set(guruKey, { at: Date.now(), data: result });
  return result;
}

function lowFallback(open, close) {
  return Math.min(open || 0, close || 0);
}

function highFallback(open, close) {
  return Math.max(open || 0, close || 0);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function computeFearGreed(watchlist, indices) {
  const all = [...watchlist, ...indices];
  if (!all.length) {
    return { score: 50, label: '중립', hint: '데이터 부족' };
  }

  const avgPct = all.reduce((acc, item) => acc + item.dayChangePct, 0) / all.length;
  const upRatio = all.filter((item) => item.dayChangePct >= 0).length / all.length;

  const base = 50 + avgPct * 8 + (upRatio - 0.5) * 35;
  const score = Math.round(clamp(base, 0, 100));

  if (score >= 75) return { score, label: '탐욕', hint: '과열 구간 주의' };
  if (score >= 60) return { score, label: '완만한 탐욕', hint: '상승 모멘텀 우위' };
  if (score >= 40) return { score, label: '중립', hint: '방향성 탐색 구간' };
  if (score >= 25) return { score, label: '완만한 공포', hint: '리스크 관리 필요' };
  return { score, label: '공포', hint: '변동성 확대 구간' };
}

function mapFearGreedLabel(input) {
  const value = String(input || '').toLowerCase();
  if (value.includes('extreme fear')) return '극단적 공포';
  if (value.includes('fear')) return '공포';
  if (value.includes('neutral')) return '중립';
  if (value.includes('greed') && value.includes('extreme')) return '극단적 탐욕';
  if (value.includes('greed')) return '탐욕';
  return '중립';
}

async function fetchExternalFearGreed() {
  const response = await fetch('https://api.alternative.me/fng/?limit=1&format=json');
  if (!response.ok) {
    throw new Error('external fear-greed api failed');
  }

  const payload = await response.json();
  const item = payload?.data?.[0];
  const score = toNumber(item?.value);

  if (!item || !Number.isFinite(score) || score <= 0) {
    throw new Error('external fear-greed malformed');
  }

  return {
    score,
    label: mapFearGreedLabel(item.value_classification),
    hint: '암호화폐 심리 지표 기반',
    source: 'alternative.me/fng',
  };
}

async function fetchFxRates() {
  const response = await fetch('https://open.er-api.com/v6/latest/USD');
  if (!response.ok) {
    throw new Error('fx api failed');
  }

  const payload = await response.json();
  return {
    krw: toNumber(payload?.rates?.KRW),
    jpy: toNumber(payload?.rates?.JPY),
    eur: toNumber(payload?.rates?.EUR),
  };
}

async function fetchNews(rssUrl, limit = 8) {
  const endpoint = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
  const response = await fetch(endpoint);

  if (!response.ok) {
    throw new Error('news api failed');
  }

  const payload = await response.json();
  const items = Array.isArray(payload.items) ? payload.items.slice(0, limit) : [];

  return items.map((item) => ({
    title: item.title,
    link: item.link,
    time: item.pubDate,
  }));
}

async function buildOverview() {
  const [indices, watchlist, fx, globalNews, koreaNews] = await Promise.all([
    Promise.all(INDEX_SYMBOLS.map((item) => fetchStooqQuote(item.symbol, item.name))),
    Promise.all(WATCHLIST_SYMBOLS.map((item) => fetchStooqQuote(item.symbol, item.name))),
    fetchFxRates(),
    fetchNews('https://feeds.content.dowjones.io/public/rss/mw_topstories', 10),
    fetchNews('https://www.yna.co.kr/rss/economy.xml', 10),
  ]);

  const fearGreed = {
    ...computeFearGreed(watchlist, indices),
    hint: '주식 지수/관심종목 breadth 기반',
    source: 'internal-stock-model',
  };

  let cryptoFearGreed = null;
  try {
    cryptoFearGreed = await fetchExternalFearGreed();
  } catch (_error) {
    cryptoFearGreed = null;
  }

  return {
    updatedAt: new Date().toISOString(),
    indices,
    watchlist,
    fearGreed,
    cryptoFearGreed,
    fx,
    news: {
      global: globalNews,
      kr: koreaNews,
    },
    sources: [
      'stooq.com',
      'open.er-api.com',
      'sec.gov (13F)',
      'api.rss2json.com + MarketWatch RSS',
      'api.rss2json.com + YNA RSS',
      'alternative.me/fng',
    ],
  };
}

app.get('/api/overview', async (_req, res) => {
  try {
    const now = Date.now();
    if (cache.data && now - cache.at < CACHE_TTL_MS) {
      res.json(cache.data);
      return;
    }

    const data = await buildOverview();
    cache.at = now;
    cache.data = data;
    res.json(data);
  } catch (error) {
    res.status(500).json({
      message: 'Failed to load market overview',
      detail: error instanceof Error ? error.message : 'unknown error',
    });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, now: new Date().toISOString() });
});

app.get('/api/gurus', (_req, res) => {
  const list = Object.entries(GURUS).map(([key, value]) => ({ key, name: value.name }));
  res.json({ items: list });
});

app.get('/api/guru-portfolio', async (req, res) => {
  try {
    const guruKey = String(req.query.guru || 'buffett');
    const data = await fetchGuruPortfolio(guruKey);
    res.json(data);
  } catch (error) {
    res.status(500).json({
      message: 'Failed to load guru portfolio',
      detail: error instanceof Error ? error.message : 'unknown error',
    });
  }
});

app.listen(PORT, HOST, () => {
  console.log(`Roket Markets server running on http://${HOST}:${PORT}`);
});
