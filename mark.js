// ---------- Config ----------
// `pair` = Binance USDT pair (WebSocket), `id` = CoinGecko id (fallback polling).
const COINS = [
  { symbol: "BTC",  pair: "btcusdt",  id: "bitcoin",      color: "#f7931a" },
  { symbol: "ETH",  pair: "ethusdt",  id: "ethereum",     color: "#8c9eff" },
  { symbol: "BNB",  pair: "bnbusdt",  id: "binancecoin",  color: "#f3ba2f" },
  { symbol: "SOL",  pair: "solusdt",  id: "solana",       color: "#14f195" },
  { symbol: "XRP",  pair: "xrpusdt",  id: "ripple",       color: "#c5cdd8" },
  { symbol: "DOGE", pair: "dogeusdt", id: "dogecoin",     color: "#e2b94a" },
  { symbol: "ADA",  pair: "adausdt",  id: "cardano",      color: "#4f8cff" },
  { symbol: "TRX",  pair: "trxusdt",  id: "tron",         color: "#ff5c5c" },
  { symbol: "AVAX", pair: "avaxusdt", id: "avalanche-2",  color: "#e84142" },
  { symbol: "LINK", pair: "linkusdt", id: "chainlink",    color: "#4b7bec" },
];

const POLL_MS = 20000; // fallback refresh interval

const track = document.getElementById("track");
const statusDot = document.getElementById("status");

// ---------- Build the track ----------
function coinHTML(c) {
  return `
    <div class="coin" data-symbol="${c.symbol}">
      <span class="coin__icon" style="background:${c.color}">${c.symbol[0]}</span>
      <span class="coin__symbol">${c.symbol}</span>
      <span class="coin__price">--</span>
      <span class="coin__change">--</span>
    </div>`;
}
const set = COINS.map(coinHTML).join("");
track.innerHTML = set + set; // twice = seamless loop

// ---------- Formatting ----------
function formatPrice(p) {
  const digits = p >= 1000 ? 2 : p >= 1 ? 3 : p >= 0.01 ? 4 : 6;
  return "$" + p.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
}

// ---------- Update items in place ----------
const lastPrice = {};

function updateCoin(symbol, price, changePct) {
  const prev = lastPrice[symbol];
  lastPrice[symbol] = price;

  document.querySelectorAll(`.coin[data-symbol="${symbol}"]`).forEach((el) => {
    const priceEl = el.querySelector(".coin__price");
    const changeEl = el.querySelector(".coin__change");

    priceEl.textContent = formatPrice(price);

    if (prev !== undefined && price !== prev) {
      priceEl.classList.remove("flash-up", "flash-down");
      void priceEl.offsetWidth;
      priceEl.classList.add(price > prev ? "flash-up" : "flash-down");
    }

    const sign = changePct >= 0 ? "▲" : "▼";
    changeEl.textContent = `${sign} ${Math.abs(changePct).toFixed(2)}%`;
    changeEl.classList.toggle("up", changePct >= 0);
    changeEl.classList.toggle("down", changePct < 0);
  });
}

// ---------- Status dot ----------
let wsLive = false;
let pollOk = false;

function refreshStatus() {
  statusDot.className = "ticker__status " + (wsLive || pollOk ? "live" : "offline");
  statusDot.title = wsLive
    ? "Live (WebSocket)"
    : pollOk
    ? `Updating every ${POLL_MS / 1000}s`
    : "Offline";
}

// ---------- 1) Fallback: CoinGecko polling ----------
async function poll() {
  // skip while the WebSocket is delivering live data
  if (wsLive) return;

  try {
    const ids = COINS.map((c) => c.id).join(",");
    const url =
      "https://api.coingecko.com/api/v3/simple/price" +
      `?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    COINS.forEach((c) => {
      const d = data[c.id];
      if (d && typeof d.usd === "number") {
        updateCoin(c.symbol, d.usd, d.usd_24h_change ?? 0);
      }
    });
    pollOk = true;
  } catch (err) {
    console.error("Price poll failed:", err);
    pollOk = false;
  }
  refreshStatus();
}

poll();
setInterval(poll, POLL_MS);

// ---------- 2) Real-time: Binance WebSocket ----------
const bySymbol = Object.fromEntries(
  COINS.map((c) => [c.pair.toUpperCase(), c.symbol])
);
const WS_HOSTS = [
  "wss://stream.binance.com:9443",
  "wss://data-stream.binance.vision", // alternate host
];

let hostIndex = 0;
let retryDelay = 2000;

function connect() {
  const streams = COINS.map((c) => `${c.pair}@miniTicker`).join("/");
  const ws = new WebSocket(`${WS_HOSTS[hostIndex]}/stream?streams=${streams}`);

  ws.onopen = () => {
    wsLive = true;
    retryDelay = 2000;
    refreshStatus();
  };

  ws.onmessage = (event) => {
    const t = JSON.parse(event.data).data;
    const symbol = bySymbol[t.s];
    if (!symbol) return;
    const price = parseFloat(t.c);
    const open = parseFloat(t.o);
    updateCoin(symbol, price, ((price - open) / open) * 100);
  };

  ws.onclose = () => {
    wsLive = false;
    refreshStatus();
    hostIndex = (hostIndex + 1) % WS_HOSTS.length; // try the other host next
    setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  };

  ws.onerror = () => ws.close();
}

connect();