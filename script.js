const revealItems = document.querySelectorAll('.reveal');
const indicesGrid = document.querySelector('#indicesGrid');
const watchlistGrid = document.querySelector('#watchlistGrid');
const newsList = document.querySelector('#newsList');
const refreshBtn = document.querySelector('#refreshBtn');
const chartRangeSelect = document.querySelector('#chartRange');
const watchSortSelect = document.querySelector('#watchSort');
const watchFilterSelect = document.querySelector('#watchFilter');
const newsSourceSelect = document.querySelector('#newsSource');
const guruSelect = document.querySelector('#guruSelect');

const marketSummary = document.querySelector('#marketSummary');
const marketMeta = document.querySelector('#marketMeta');
const upCount = document.querySelector('#upCount');
const downCount = document.querySelector('#downCount');
const fxRate = document.querySelector('#fxRate');

const usdKrwValue = document.querySelector('#usdKrwValue');
const usdJpyValue = document.querySelector('#usdJpyValue');
const usdEurValue = document.querySelector('#usdEurValue');
const fearGreedValue = document.querySelector('#fearGreedValue');
const fearGreedLabel = document.querySelector('#fearGreedLabel');
const fearGreedMeter = document.querySelector('#fearGreedMeter');
const fearGreedSource = document.querySelector('#fearGreedSource');
const fearCard = document.querySelector('.fear-card');
const fearGreedNote = document.querySelector('#fearGreedNote');

const sourceText = document.querySelector('#sourceText');
const updatedText = document.querySelector('#updatedText');
const guruMeta = document.querySelector('#guruMeta');
const guruTableBody = document.querySelector('#guruTableBody');
const guruNote = document.querySelector('#guruNote');

let latestData = null;

function applyStateFromQuery() {
  const params = new URLSearchParams(window.location.search);

  const chartRange = params.get('range');
  const watchSort = params.get('sort');
  const watchFilter = params.get('filter');
  const newsSource = params.get('news');
  const guru = params.get('guru');

  if (chartRange && chartRangeSelect?.querySelector(`option[value="${chartRange}"]`)) {
    chartRangeSelect.value = chartRange;
  }
  if (watchSort && watchSortSelect?.querySelector(`option[value="${watchSort}"]`)) {
    watchSortSelect.value = watchSort;
  }
  if (watchFilter && watchFilterSelect?.querySelector(`option[value="${watchFilter}"]`)) {
    watchFilterSelect.value = watchFilter;
  }
  if (newsSource && newsSourceSelect?.querySelector(`option[value="${newsSource}"]`)) {
    newsSourceSelect.value = newsSource;
  }
  if (guru && guruSelect?.querySelector(`option[value="${guru}"]`)) {
    guruSelect.value = guru;
  }
}

function syncQueryFromState() {
  const params = new URLSearchParams(window.location.search);

  params.set('range', chartRangeSelect?.value || '12');
  params.set('sort', watchSortSelect?.value || 'changeDesc');
  params.set('filter', watchFilterSelect?.value || 'all');
  params.set('news', newsSourceSelect?.value || 'global');
  params.set('guru', guruSelect?.value || 'buffett');

  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        revealObserver.unobserve(entry.target);
      }
    });
  },
  {
    threshold: 0.2,
    rootMargin: '0px 0px -8% 0px',
  }
);

revealItems.forEach((item, index) => {
  item.style.transitionDelay = `${Math.min(index * 55, 280)}ms`;
  revealObserver.observe(item);
});

function formatNumber(value, digits = 2) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatPercent(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function formatSigned(value, digits = 2) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function formatMoney(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return value.toLocaleString('en-US');
}

function renderTickerCards(container, items) {
  container.innerHTML = '';

  items.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'ticker-card glass';

    const directionClass = item.dayChangePct >= 0 ? 'up' : 'down';

    card.innerHTML = `
      <div class="ticker-head">
        <div>
          <p class="ticker-name">${item.name}</p>
          <p class="ticker-symbol">${item.symbol}</p>
        </div>
      </div>
      <p class="ticker-price">${formatNumber(item.close, 2)}</p>
      <p class="ticker-change ${directionClass}">
        ${formatSigned(item.dayChange, 2)} (${formatPercent(item.dayChangePct)})
      </p>
      <div class="sparkline-wrap">${buildSparklineSvg(item.sparkline, item.dayChangePct >= 0)}</div>
      <p class="ticker-meta">고가 ${formatNumber(item.high, 2)} · 저가 ${formatNumber(item.low, 2)}</p>
    `;

    container.append(card);
  });
}

function buildSparklineSvg(points, isUp) {
  const rangeSize = Number(chartRangeSelect?.value || 12);
  const sampled = Array.isArray(points) ? points.slice(-rangeSize) : [];

  if (sampled.length < 2) {
    return '<svg class="sparkline" viewBox="0 0 180 42" preserveAspectRatio="none"></svg>';
  }

  const width = 180;
  const height = 42;
  const min = Math.min(...sampled);
  const max = Math.max(...sampled);
  const range = max - min || 1;

  const polyline = sampled
    .map((value, index) => {
      const x = (index / (sampled.length - 1)) * width;
      const y = height - ((value - min) / range) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const color = isUp ? '#0d7a51' : '#bc3552';

  return `
    <svg class="sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${polyline}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" />
    </svg>
  `;
}

function renderNews(items) {
  newsList.innerHTML = '';

  items.forEach((news) => {
    const li = document.createElement('li');
    li.className = 'news-item glass';
    li.innerHTML = `
      <a href="${news.link}" target="_blank" rel="noreferrer noopener">${news.title}</a>
      <span class="news-time">${news.time}</span>
    `;
    newsList.append(li);
  });
}

function updateHeroStats(watchlist, fx) {
  const rising = watchlist.filter((item) => item.dayChangePct >= 0).length;
  const falling = watchlist.length - rising;

  upCount.textContent = String(rising);
  downCount.textContent = String(falling);
  fxRate.textContent = formatNumber(fx.krw, 2);

  marketSummary.textContent =
    rising >= falling ? '오늘은 상승 우위 분위기입니다.' : '오늘은 방어적인 흐름입니다.';
  marketMeta.textContent = '장중 변동성에 맞춰 데이터가 자동으로 갱신됩니다.';
}

function updateFxPanel(fx) {
  usdKrwValue.textContent = formatNumber(fx.krw, 2);
  usdJpyValue.textContent = formatNumber(fx.jpy, 2);
  usdEurValue.textContent = formatNumber(fx.eur, 4);
}

function updateFearGreed(fearGreed) {
  if (!fearGreed) {
    fearGreedValue.textContent = '-';
    fearGreedLabel.textContent = '산출 실패';
    fearGreedMeter.style.width = '0%';
    fearGreedSource.textContent = 'source: internal-stock-model';
    if (fearGreedNote) fearGreedNote.textContent = '주식 기준 데이터 부족';
    if (fearCard) fearCard.dataset.tone = 'neutral';
    return;
  }

  const tone = fearGreed.score >= 60 ? 'greed' : fearGreed.score < 40 ? 'fear' : 'neutral';

  fearGreedValue.textContent = String(fearGreed.score);
  fearGreedLabel.textContent = `${fearGreed.label} · ${fearGreed.hint}`;
  fearGreedMeter.style.width = `${fearGreed.score}%`;
  fearGreedSource.textContent = `source: ${fearGreed.source || 'internal'}`;
  if (fearCard) fearCard.dataset.tone = tone;
}

function updateFearGreedNote(cryptoFearGreed) {
  if (!fearGreedNote) return;

  if (!cryptoFearGreed) {
    fearGreedNote.textContent = 'CNN 원본은 봇 차단으로 직접 연동 불가';
    return;
  }

  fearGreedNote.textContent = `참고(암호화폐): ${cryptoFearGreed.score} ${cryptoFearGreed.label}`;
}

function applyWatchlistFilters(items) {
  const mode = watchFilterSelect?.value || 'all';
  let filtered = [...items];

  if (mode === 'up') {
    filtered = filtered.filter((item) => item.dayChangePct >= 0);
  }
  if (mode === 'down') {
    filtered = filtered.filter((item) => item.dayChangePct < 0);
  }

  const sort = watchSortSelect?.value || 'changeDesc';
  if (sort === 'changeDesc') filtered.sort((a, b) => b.dayChangePct - a.dayChangePct);
  if (sort === 'changeAsc') filtered.sort((a, b) => a.dayChangePct - b.dayChangePct);
  if (sort === 'priceDesc') filtered.sort((a, b) => b.close - a.close);
  if (sort === 'priceAsc') filtered.sort((a, b) => a.close - b.close);
  if (sort === 'nameAsc') filtered.sort((a, b) => a.name.localeCompare(b.name));

  return filtered;
}

function renderDashboard(data) {
  const newsMode = newsSourceSelect?.value || 'global';
  const selectedNews = data.news?.[newsMode] || data.news?.global || [];
  const filteredWatchlist = applyWatchlistFilters(data.watchlist);
  renderTickerCards(indicesGrid, data.indices);
  renderTickerCards(watchlistGrid, filteredWatchlist);
  renderNews(selectedNews);
  updateHeroStats(data.watchlist, data.fx);
  updateFxPanel(data.fx);
  updateFearGreed(data.fearGreed);
  updateFearGreedNote(data.cryptoFearGreed);
  updateFooter(data);
}

function updateFooter(data) {
  sourceText.textContent = `Sources: ${data.sources.join(' | ')}`;
  updatedText.textContent = `마지막 업데이트: ${new Date(data.updatedAt).toLocaleString('ko-KR')}`;
}

function renderGuruTable(payload) {
  if (!guruMeta || !guruTableBody || !guruNote) return;

  const asOf = payload.asOfDate || '-';
  const prev = payload.previousAsOfDate || '-';
  guruMeta.textContent = `${payload.guru} · 기준일 ${asOf} (직전 ${prev})`;
  guruNote.textContent = payload.note || '13F는 분기 공시 데이터입니다.';

  guruTableBody.innerHTML = '';

  payload.topHoldings.forEach((item) => {
    const tr = document.createElement('tr');
    const qoqClass =
      typeof item.changePct === 'number' ? (item.changePct >= 0 ? 'qoq-up' : 'qoq-down') : '';
    const qoqText = typeof item.changePct === 'number' ? `${formatSigned(item.changePct)}%` : '신규/비교불가';

    tr.innerHTML = `
      <td>${item.issuer}</td>
      <td>${formatPercent(item.weightPct)}</td>
      <td>${formatMoney(item.value)}</td>
      <td class="${qoqClass}">${qoqText}</td>
    `;
    guruTableBody.append(tr);
  });
}

async function loadGuruPortfolio() {
  if (!guruSelect || !guruMeta || !guruTableBody) return;

  const selected = guruSelect.value;
  if (!selected) return;

  guruMeta.textContent = '포트폴리오 불러오는 중...';

  try {
    const response = await fetch(`/api/guru-portfolio?guru=${encodeURIComponent(selected)}`, {
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error('guru portfolio fetch failed');
    }

    const data = await response.json();
    renderGuruTable(data);
  } catch (_error) {
    guruMeta.textContent = '포트폴리오를 불러오지 못했습니다.';
    guruTableBody.innerHTML = '<tr><td colspan="4">잠시 후 다시 시도해 주세요.</td></tr>';
  }
}

async function loadGuruList() {
  if (!guruSelect) return;

  try {
    const response = await fetch('/api/gurus', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('gurus fetch failed');
    }

    const data = await response.json();
    guruSelect.innerHTML = '';

    data.items.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.key;
      option.textContent = item.name;
      guruSelect.append(option);
    });

    applyStateFromQuery();
    syncQueryFromState();
    await loadGuruPortfolio();
  } catch (_error) {
    if (guruMeta) guruMeta.textContent = '대가 목록을 불러오지 못했습니다.';
  }
}

async function loadOverview() {
  refreshBtn.disabled = true;
  refreshBtn.textContent = '갱신 중...';

  try {
    const response = await fetch('/api/overview', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('overview request failed');
    }

    const data = await response.json();
    latestData = data;
    renderDashboard(data);
  } catch (error) {
    marketSummary.textContent = '데이터를 가져오지 못했습니다.';
    marketMeta.textContent = '잠시 후 다시 시도하거나 서버 로그를 확인하세요.';
    indicesGrid.innerHTML = '<article class="ticker-card glass">지수 데이터를 불러오지 못했습니다.</article>';
    watchlistGrid.innerHTML = '<article class="ticker-card glass">종목 데이터를 불러오지 못했습니다.</article>';
    newsList.innerHTML = '<li class="news-item glass">뉴스 데이터를 불러오지 못했습니다.</li>';
    updateFearGreed(null);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = '지금 새로고침';
  }
}

refreshBtn.addEventListener('click', loadOverview);

function rerenderFromState() {
  syncQueryFromState();
  if (latestData) {
    renderDashboard(latestData);
  }
}

chartRangeSelect?.addEventListener('change', rerenderFromState);
watchSortSelect?.addEventListener('change', rerenderFromState);
watchFilterSelect?.addEventListener('change', rerenderFromState);
newsSourceSelect?.addEventListener('change', rerenderFromState);
guruSelect?.addEventListener('change', async () => {
  syncQueryFromState();
  await loadGuruPortfolio();
});

applyStateFromQuery();
syncQueryFromState();
loadOverview();
loadGuruList();
setInterval(loadOverview, 120000);
