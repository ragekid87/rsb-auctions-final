const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const lotsEl = document.querySelector("#lots");
const signupPanel = document.querySelector("#signupPanel");
const signupForm = document.querySelector("#signupForm");
const bidderPanel = document.querySelector("#bidderPanel");
const bidderName = document.querySelector("#bidderName");
const winningTotal = document.querySelector("#winningTotal");
const clientLogoutBtn = document.querySelector("#clientLogoutBtn");
const lotTemplate = document.querySelector("#lotTemplate");
const auctionBubble = document.querySelector("#auctionBubble");
const bubbleTitle = auctionBubble.querySelector("strong");
const bubbleText = auctionBubble.querySelector("span");
const nextAuctionBanner = document.querySelector("#nextAuctionBanner");
const nextAuctionCountdown = document.querySelector("#nextAuctionCountdown");
const nextAuctionDate = document.querySelector("#nextAuctionDate");
let latestLots = [];
let latestNotificationAt = Number(localStorage.getItem("latestNotificationAt") || 0);
let nextAuctionAt = 0;
const announcedWinners = new Set(JSON.parse(sessionStorage.getItem("announcedWinners") || "[]"));
let firstAuctionLoad = true;
let clientSignedIn = false;
let clientTimeoutHandle = null;
let clientTimedOut = false;
window.auctionAppReady = true;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: options.body instanceof FormData ? {} : { "content-type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function showError(error) {
  alert(error.message || error);
}

function showBubble(title, message, duration = 6500) {
  bubbleTitle.textContent = title;
  bubbleText.textContent = message;
  auctionBubble.classList.remove("hidden");
  auctionBubble.classList.add("show");
  clearTimeout(showBubble.timeout);
  showBubble.timeout = setTimeout(() => {
    auctionBubble.classList.remove("show");
    auctionBubble.classList.add("hidden");
  }, duration);
}

function resetClientTimeout() {
  clearTimeout(clientTimeoutHandle);
  clientTimedOut = false;
  if (!clientSignedIn) return;
  clientTimeoutHandle = setTimeout(handleClientTimeout, 5 * 60 * 1000);
}

async function handleClientTimeout() {
  if (!clientSignedIn || clientTimedOut) return;
  clientTimedOut = true;
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
  } catch {
    // The signup cookie may already be gone.
  }
  clientSignedIn = false;
  latestNotificationAt = Date.now();
  localStorage.setItem("latestNotificationAt", String(latestNotificationAt));
  showBubble("Signed out", "No activity for 5 minutes. Please sign up again to bid.", 9000);
  await loadAuction();
}

["pointerdown", "keydown", "touchstart", "input", "change"].forEach((eventName) => {
  document.addEventListener(eventName, resetClientTimeout, { passive: true });
});

function minimumBid(lot) {
  const current = highBidAmount(lot);
  return current === null ? startingBid(lot) : current;
}

function bidBase(lot) {
  const current = highBidAmount(lot);
  return current === null ? startingBid(lot) : current;
}

function startingBid(lot) {
  const amount = Number(lot.startingBid);
  return Number.isFinite(amount) ? amount : 0;
}

function highBidAmount(lot) {
  const amount = Number(lot.highBid && lot.highBid.amount);
  return Number.isFinite(amount) ? amount : null;
}

function renderLotMedia(container, lot) {
  if (!container || !lot.imageUrl) return;
  container.classList.remove("hidden");
  container.innerHTML = "";
  if (lot.mediaType === "video" || /\.(mp4|webm|mov)$/i.test(lot.imageUrl)) {
    const video = document.createElement("video");
    video.src = lot.imageUrl;
    video.controls = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    container.append(video);
    return;
  }
  const image = document.createElement("img");
  image.src = lot.imageUrl;
  image.alt = lot.title || "Auction item";
  image.loading = "lazy";
  container.append(image);
}

function personName(person, fallback = "Unknown bidder") {
  const fullName = [person?.name, person?.surname].filter(Boolean).join(" ").trim();
  return fullName || fallback;
}

function formatCountdown(target) {
  const remaining = Math.max(0, Number(target || 0) - Date.now());
  const totalMinutes = Math.floor(remaining / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (remaining <= 0) return "Starting soon";
  return `${days} day${days === 1 ? "" : "s"} ${hours} hour${hours === 1 ? "" : "s"} ${minutes} min`;
}

function ordinalDay(day) {
  if (day > 3 && day < 21) return `${day}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th";
  return `${day}${suffix}`;
}

function formatAuctionDate(target) {
  const date = new Date(target);
  const weekday = date.toLocaleDateString("en-ZA", { weekday: "long" });
  const month = date.toLocaleDateString("en-ZA", { month: "long" });
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `Next auction ${weekday} ${ordinalDay(date.getDate())} ${month} at ${hour}H${minute}`;
}

function renderNextAuction(settings = {}) {
  nextAuctionAt = Number(settings.nextAuctionAt || 0);
  if (!nextAuctionBanner || !nextAuctionCountdown || !nextAuctionDate) return;
  if (!nextAuctionAt) {
    nextAuctionBanner.classList.add("hidden");
    return;
  }
  nextAuctionBanner.classList.remove("hidden");
  nextAuctionCountdown.textContent = formatAuctionDate(nextAuctionAt);
  nextAuctionDate.textContent = formatCountdown(nextAuctionAt);
}

function winnerEntry(lot, participant) {
  if (!participant) return null;
  const winners = Array.isArray(lot.winners) ? lot.winners : [];
  return winners.find((entry) => (entry.participant?.id || entry.id) === participant.id) || null;
}

function isWinner(lot, participant) {
  return Boolean(winnerEntry(lot, participant) || (participant && lot.winner && lot.winner.id === participant.id));
}

async function placeBid(lot, amount) {
  await api(`/api/lots/${lot.id}/bid`, {
    method: "POST",
    body: JSON.stringify({ amount })
  });
  await loadAuction();
}

async function choosePurchaseQuantity(lot, quantity) {
  await api(`/api/lots/${lot.id}/buy-quantity`, {
    method: "POST",
    body: JSON.stringify({ quantity })
  });
  await loadAuction();
}

function showAuctionNotification(notice) {
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(notice.title || "RSB Auctions", {
      body: notice.message || "The next auction is coming up.",
      icon: "/assets/rsb-auction.png"
    });
  } else {
    showBubble(notice.title || "RSB Auctions", notice.message || "The next auction is coming up.", 9000);
  }
}

async function loadNotifications(participant) {
  if (!participant) return;
  try {
    const data = await api(`/api/notifications?since=${latestNotificationAt}`);
    for (const notice of data.notifications || []) {
      latestNotificationAt = Math.max(latestNotificationAt, Number(notice.createdAt || 0));
      showAuctionNotification(notice);
    }
    localStorage.setItem("latestNotificationAt", String(latestNotificationAt));
  } catch {
    // The user may not have an active signup cookie yet.
  }
}

function checkWinnerNotifications(lots) {
  for (const lot of lots) {
    const winners = Array.isArray(lot.winners) ? lot.winners : [];
    if (lot.status === "ended" && (winners.length || lot.winner) && !announcedWinners.has(lot.id)) {
      announcedWinners.add(lot.id);
      sessionStorage.setItem("announcedWinners", JSON.stringify([...announcedWinners]));
      if (firstAuctionLoad) continue;
      const names = winners.length ? winners.slice(0, 3).map((entry) => personName(entry.participant || entry)).join(", ") : personName(lot.winner);
      showBubble("Qualifying bidders", `${names} can purchase ${lot.title}`, 10000);
    }
  }
  firstAuctionLoad = false;
}

function showHighestBidderUpdate() {
  const liveLots = latestLots.filter((lot) => lot.status === "live" && highBidAmount(lot) !== null && lot.highBidder);
  if (!liveLots.length) return;
  liveLots.sort((a, b) => highBidAmount(b) - highBidAmount(a));
  const lot = liveLots[0];
  showBubble("Highest bidder", `${personName(lot.highBidder)} leads ${lot.title}`, 6500);
}

function renderLots(lots, participant) {
  lots = Array.isArray(lots) ? [...lots] : [];
  lots.sort((a, b) => {
    const statusRank = { live: 0, waiting: 1, ended: 2 };
    return (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3) || Number(b.startedAt || 0) - Number(a.startedAt || 0);
  });
  lotsEl.innerHTML = "";
  if (!lots.length) {
    lotsEl.innerHTML = '<div class="panel"><h2>No auction item is live yet</h2><p>Please wait for the admin to start the next bid.</p></div>';
    return;
  }

  for (const lot of lots) {
    const node = lotTemplate.content.firstElementChild.cloneNode(true);
    const badge = node.querySelector(".badge");
    const bidForm = node.querySelector(".bid-form");
    const amount = bidForm.elements.amount;
    const quickButtons = node.querySelectorAll(".quick-bids button");
    const winnerBuy = node.querySelector(".winner-buy");
    const buyButtons = winnerBuy.querySelectorAll("button");
    renderLotMedia(node.querySelector(".lot-media"), lot);
    node.querySelector("h3").textContent = lot.title;
    node.querySelector(".timer").textContent = lot.status === "live" ? `${lot.secondsLeft}s` : lot.status;
    node.querySelector(".bid-count").textContent = lot.bidCount;
    node.querySelector(".lot-quantity").textContent = `${lot.availableQuantity || 1}`;
    node.querySelector(".start-bid").textContent = money.format(startingBid(lot));
    badge.textContent = lot.status;
    badge.classList.toggle("live", lot.status === "live");
    amount.value = "";
    amount.placeholder = "Bid amount";
    amount.min = minimumBid(lot);

    const disabled = !participant || lot.status !== "live";
    amount.disabled = disabled;
    bidForm.querySelector("button").disabled = disabled;
    quickButtons.forEach((button) => {
      button.disabled = disabled;
      button.addEventListener("click", async () => {
        try {
          await placeBid(lot, bidBase(lot) + Number(button.dataset.increment));
        } catch (error) {
          showError(error);
        }
      });
    });
    if (lot.status === "ended" && (lot.winner || (Array.isArray(lot.winners) && lot.winners.length))) {
      const winners = Array.isArray(lot.winners) ? lot.winners : [];
      const winnerNames = winners.length ? winners.map((entry) => personName(entry.participant || entry)).join(", ") : personName(lot.winner);
      const entry = winnerEntry(lot, participant);
      node.querySelector(".winner").textContent = winners.length > 1 ? `Qualifying bidders: ${winnerNames}` : `Winner: ${winnerNames}`;
      if (isWinner(lot, participant)) {
        winnerBuy.classList.remove("hidden");
        winnerBuy.querySelector("p").textContent = `${entry?.confirmed ? "Confirmed" : "You qualify"} to purchase 1 lot at your final bid.`;
        buyButtons.forEach((button) => {
          button.disabled = Boolean(entry?.confirmed);
          button.addEventListener("click", async () => {
            try {
              await choosePurchaseQuantity(lot, 1);
            } catch (error) {
              showError(error);
            }
          });
        });
      }
    }

    bidForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await placeBid(lot, Number(amount.value));
      } catch (error) {
        showError(error);
      }
    });

    lotsEl.append(node);
  }
}

async function loadAuction() {
  try {
    const data = await api("/api/auction");
    data.lots = Array.isArray(data.lots) ? data.lots : [];
    renderNextAuction(data.settings || {});
    latestLots = data.lots;
    checkWinnerNotifications(data.lots);
    if (data.participant) {
      const wasSignedOut = !clientSignedIn;
      clientSignedIn = true;
      signupPanel.classList.add("hidden");
      bidderPanel.classList.remove("hidden");
      bidderName.textContent = personName(data.participant, "Signed in bidder");
      winningTotal.textContent = `Winning total: ${money.format(data.mySummary.total)}`;
      if (wasSignedOut) resetClientTimeout();
      await loadNotifications(data.participant);
    } else {
      clientSignedIn = false;
      clearTimeout(clientTimeoutHandle);
      signupPanel.classList.remove("hidden");
      bidderPanel.classList.add("hidden");
    }
    renderLots(data.lots, data.participant);
  } catch (error) {
    showError(error);
  }
}

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(signupForm);
  try {
    await api("/api/signup", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(formData))
    });
    signupForm.reset();
    await loadAuction();
  } catch (error) {
    showError(error);
  }
});

clientLogoutBtn?.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
    clientSignedIn = false;
    clearTimeout(clientTimeoutHandle);
    latestNotificationAt = Date.now();
    localStorage.setItem("latestNotificationAt", String(latestNotificationAt));
    await loadAuction();
  } catch (error) {
    showError(error);
  }
});

loadAuction();
setInterval(loadAuction, 2000);
setInterval(() => renderNextAuction({ nextAuctionAt }), 30000);
setInterval(showHighestBidderUpdate, 10000);
