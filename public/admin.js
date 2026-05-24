const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const loginPanel = document.querySelector("#loginPanel");
const adminPanel = document.querySelector("#adminPanel");
const loginForm = document.querySelector("#loginForm");
const lotForm = document.querySelector("#lotForm");
const adminLots = document.querySelector("#adminLots");
const participants = document.querySelector("#participants");
const adminTotals = document.querySelector("#adminTotals");
const logoutBtn = document.querySelector("#logoutBtn");
const notifyAuctionBtn = document.querySelector("#notifyAuctionBtn");
const notify15Btn = document.querySelector("#notify15Btn");
const clearLiveItemsBtn = document.querySelector("#clearLiveItemsBtn");
const lotSearch = document.querySelector("#lotSearch");
const nextAuctionForm = document.querySelector("#nextAuctionForm");
const nextAuctionInput = document.querySelector("#nextAuctionInput");
const clearNextAuctionBtn = document.querySelector("#clearNextAuctionBtn");
const editLotDialog = document.querySelector("#editLotDialog");
const editLotForm = document.querySelector("#editLotForm");
const closeEditLot = document.querySelector("#closeEditLot");
const adminBubble = document.querySelector("#adminBubble");
let latestAdminData = { lots: [], participants: [] };
let firstAdminLoad = true;
let seenEndedLots = new Set();
let adminTimeoutHandle = null;
let adminTimedOut = false;
window.auctionAdminReady = true;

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

function showAdminNotice(title, message, duration = 6500) {
  if (!adminBubble) {
    alert(`${title}: ${message}`);
    return;
  }
  adminBubble.querySelector("strong").textContent = title;
  adminBubble.querySelector("span").textContent = message;
  adminBubble.classList.remove("hidden");
  adminBubble.classList.add("show");
  clearTimeout(showAdminNotice.timeout);
  showAdminNotice.timeout = setTimeout(() => {
    adminBubble.classList.remove("show");
    adminBubble.classList.add("hidden");
  }, duration);
}

function resetAdminTimeout() {
  clearTimeout(adminTimeoutHandle);
  adminTimedOut = false;
  if (adminPanel.classList.contains("hidden")) return;
  adminTimeoutHandle = setTimeout(handleAdminTimeout, 30000);
}

async function handleAdminTimeout() {
  if (adminPanel.classList.contains("hidden") || adminTimedOut) return;
  adminTimedOut = true;
  try {
    await api("/api/admin/logout", { method: "POST", body: "{}" });
  } catch {
    // The server may already have cleared the session.
  }
  loginPanel.classList.remove("hidden");
  adminPanel.classList.add("hidden");
  showAdminNotice("Admin timed out", "No activity for 30 seconds. Please log in again.", 9000);
}

["pointerdown", "keydown", "touchstart", "input", "change"].forEach((eventName) => {
  document.addEventListener(eventName, resetAdminTimeout, { passive: true });
});

function row(title, detail, actions = [], status = "") {
  const element = document.createElement("article");
  element.className = `admin-row${status ? ` ${status}` : ""}`;
  const text = document.createElement("div");
  text.className = "admin-row-text";
  const heading = document.createElement("h3");
  const paragraph = document.createElement("p");
  heading.textContent = title;
  paragraph.textContent = detail;
  text.append(heading, paragraph);
  const actionWrap = document.createElement("div");
  actionWrap.className = "admin-actions";
  for (const action of actions) actionWrap.append(action);
  element.append(text, actionWrap);
  return element;
}

function button(label, onClick, variant = "") {
  const item = document.createElement("button");
  item.type = "button";
  item.textContent = label;
  if (variant) item.className = variant;
  item.addEventListener("click", onClick);
  return item;
}

function editLot(lot) {
  editLotForm.elements.id.value = lot.id;
  editLotForm.elements.title.value = lot.title || "";
  editLotForm.elements.description.value = lot.description || lot.title || "";
  editLotForm.elements.availableQuantity.value = String(lot.availableQuantity || 1);
  editLotForm.elements.startingBid.value = String(Number(lot.startingBid || 0));
  editLotDialog.showModal();
}

function amount(value) {
  const number = Number(value);
  return money.format(Number.isFinite(number) ? number : 0);
}

function personName(person, fallback = "Unknown bidder") {
  const fullName = [person?.name, person?.surname].filter(Boolean).join(" ").trim();
  return fullName || fallback;
}

function winnerNames(lot) {
  const winners = Array.isArray(lot.winners) ? lot.winners : [];
  if (winners.length) return winners.map((item) => personName(item.participant || item)).join(", ");
  if (lot.winner) return personName(lot.winner);
  return "";
}

function checkLotCloseNotifications(lots) {
  lots = Array.isArray(lots) ? lots : [];
  const endedNow = new Set(lots.filter((lot) => lot.status === "ended").map((lot) => lot.id));
  for (const lot of lots) {
    if (lot.status !== "ended" || seenEndedLots.has(lot.id)) continue;
    if (!firstAdminLoad) {
      const names = winnerNames(lot);
      showAdminNotice("Item closed", names ? `${lot.title} closed. Winner: ${names}` : `${lot.title} closed without a winning bid.`, 9000);
    }
  }
  seenEndedLots = endedNow;
  firstAdminLoad = false;
}

function statusText(lot) {
  if (lot.status === "live") return `${lot.secondsLeft ?? "-"}s live`;
  if (lot.status === "ended") return "Ended";
  return "Waiting";
}

function renderLotDetail(lot) {
  const parts = [
    statusText(lot),
    `${lot.availableQuantity || 1} lot${Number(lot.availableQuantity || 1) === 1 ? "" : "s"}`,
    `Start: ${amount(lot.startingBid)}`,
    `${lot.bidCount || 0} bid${Number(lot.bidCount || 0) === 1 ? "" : "s"}`
  ];
  if (lot.imageUrl) parts.push(lot.mediaType === "video" || /\.(mp4|webm|mov)$/i.test(lot.imageUrl) ? "Video uploaded" : "Photo uploaded");
  if (lot.status === "ended" && Array.isArray(lot.winners) && lot.winners.length) parts.push(`Winners: ${lot.winners.length}`);
  else if (lot.status === "ended" && lot.winner) parts.push("Winners: 1");
  return parts.join(" | ");
}

function totalCard(label, value, detail) {
  const card = document.createElement("article");
  card.className = "total-card";
  const heading = document.createElement("span");
  const strong = document.createElement("strong");
  const small = document.createElement("p");
  heading.textContent = label;
  strong.textContent = value;
  small.textContent = detail;
  card.append(heading, strong, small);
  return card;
}

function actionCard(label, detail, action) {
  const card = totalCard(label, "Clear", detail);
  const control = button("Clear auction totals", action, "secondary danger");
  card.append(control);
  return card;
}

function renderTotals(data) {
  const totals = data.totals || {};
  adminTotals.innerHTML = "";
  adminTotals.append(
    totalCard("Auction total", amount(totals.auctionTotal), "Winning totals from ended lots"),
    totalCard("Sold lots", `${Number(totals.soldLots || 0)} / ${Number(totals.totalLots || 0)}`, "Ended lots with winning bids"),
    totalCard("Bids placed", `${Number(totals.totalBids || 0)}`, "All bids recorded tonight"),
    totalCard("Development donation", `R${Number(totals.donationAmount || 10)}`, `FNB eWallet to ${totals.donationCell || "0828510823"}`),
    actionCard("Reconciled totals", "Use after confirmed amounts are paid.", clearAuctionTotals)
  );
}

async function clearAuctionTotals() {
  if (!confirm("Clear auction totals for ended lots after confirming payment?")) return;
  try {
    await api("/api/admin/clear-totals", { method: "POST", body: "{}" });
    await loadAdmin();
    showAdminNotice("Totals cleared", "Auction totals were cleared after confirmation.");
  } catch (error) {
    showError(error);
  }
}

function toDateTimeLocal(value) {
  const timestamp = Number(value || 0);
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

async function saveNextAuction(timestamp) {
  await api("/api/admin/next-auction", {
    method: "POST",
    body: JSON.stringify({ nextAuctionAt: timestamp })
  });
  await loadAdmin();
  showAdminNotice("Setting saved", timestamp ? "Next auction countdown was saved." : "Next auction countdown was cleared.");
}

function render(data) {
  data.lots = Array.isArray(data.lots) ? data.lots : [];
  data.participants = Array.isArray(data.participants) ? data.participants : [];
  checkLotCloseNotifications(data.lots);
  latestAdminData = data;
  adminLots.innerHTML = "";
  participants.innerHTML = "";
  renderTotals(data);
  if (nextAuctionInput && document.activeElement !== nextAuctionInput) {
    nextAuctionInput.value = toDateTimeLocal(data.settings?.nextAuctionAt);
  }

  const query = (lotSearch?.value || "").trim().toLowerCase();
  const lots = query ? data.lots.filter((lot) => String(lot.title || "").toLowerCase().includes(query)) : data.lots;

  if (!lots.length) {
    adminLots.innerHTML = '<div class="panel"><p>No lots uploaded yet.</p></div>';
  }
  for (const lot of lots) {
    const lotPathId = encodeURIComponent(lot.id);
    const detail = renderLotDetail(lot);
    adminLots.append(row(lot.title, detail, [
      button("Edit", () => editLot(lot), "secondary"),
      button("Start 120s", async () => {
        try {
          await api(`/api/admin/lots/${lotPathId}/start`, { method: "POST", body: "{}" });
          await loadAdmin();
          showAdminNotice("Item live", `${lot.title} is now live for bidding.`);
        } catch (error) {
          showError(error);
        }
      }),
      button("Delete this lot", async () => {
        if (!confirm(`Delete only this lot: ${lot.title}?`)) return;
        try {
          await api(`/api/admin/lots/${lotPathId}`, { method: "DELETE", body: "{}" });
          await loadAdmin();
        } catch (error) {
          showError(error);
        }
      }, "secondary danger")
    ], `status-${lot.status}`));
  }

  if (!data.participants.length) {
    participants.innerHTML = '<div class="panel"><p>No participants yet.</p></div>';
  }
  for (const person of data.participants) {
    const adminLabel = person.isAdmin ? " | Admin" : "";
    const detail = `${person.email} | ${person.contact} | Wins: ${person.wonCount} | Total: ${amount(person.winningTotal)}${person.removed ? " | Removed" : ""}${adminLabel}`;
    const actions = person.removed ? [
      button("Re-add", async () => {
        if (!confirm(`Re-add ${personName(person)}?`)) return;
        try {
          await api(`/api/admin/participants/${person.id}/readd`, { method: "POST", body: "{}" });
          await loadAdmin();
          showAdminNotice("Setting saved", `${personName(person)} was re-added.`);
        } catch (error) {
          showError(error);
        }
      }, "secondary")
    ] : [
      button(person.isAdmin ? "Remove admin" : "Make admin", async () => {
        const path = person.isAdmin ? "remove-admin" : "make-admin";
        const message = person.isAdmin ? `Remove admin access from ${personName(person)}?` : `Make ${personName(person)} an admin? They will log in with their email or contact number and the current admin password.`;
        if (!confirm(message)) return;
        try {
          await api(`/api/admin/participants/${person.id}/${path}`, { method: "POST", body: "{}" });
          await loadAdmin();
          showAdminNotice("Setting saved", person.isAdmin ? "Admin access was removed." : "Client was made admin.");
        } catch (error) {
          showError(error);
        }
      }, "secondary"),
      ...(Array.isArray(person.wonLots) && person.wonLots.length ? [button("Remove winning lot", async () => {
        const choices = person.wonLots.map((lot, index) => `${index + 1}. ${lot.title} - ${amount(lot.purchaseTotal)}`).join("\n");
        const answer = prompt(`Which winning lot must be removed from ${personName(person)}?\n${choices}`, "1");
        if (answer === null) return;
        const index = Number(answer) - 1;
        const lot = person.wonLots[index];
        if (!lot) {
          alert("Please enter one of the listed numbers.");
          return;
        }
        if (!confirm(`Remove ${lot.title} from ${personName(person)}'s winning lots?`)) return;
        try {
          await api(`/api/admin/participants/${person.id}/wins/${encodeURIComponent(lot.id)}/remove`, { method: "POST", body: "{}" });
          await loadAdmin();
          showAdminNotice("Winning lot removed", `${lot.title} was removed from ${personName(person)}.`);
        } catch (error) {
          showError(error);
        }
      }, "secondary danger")] : []),
      button("Remove", async () => {
        if (!confirm(`Remove ${personName(person)}?`)) return;
        try {
          await api(`/api/admin/participants/${person.id}/remove`, { method: "POST", body: "{}" });
          await loadAdmin();
          showAdminNotice("Setting saved", `${personName(person)} was removed.`);
        } catch (error) {
          showError(error);
        }
      }, "secondary danger")
    ];
    participants.append(row(personName(person), detail, actions, person.removed ? "status-removed" : ""));
  }
}

async function loadAdmin() {
  try {
    const wasLoggedOut = adminPanel.classList.contains("hidden");
    const data = await api("/api/admin");
    loginPanel.classList.add("hidden");
    adminPanel.classList.remove("hidden");
    render(data);
    if (wasLoggedOut) resetAdminTimeout();
  } catch {
    loginPanel.classList.remove("hidden");
    adminPanel.classList.add("hidden");
    clearTimeout(adminTimeoutHandle);
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: loginForm.elements.username.value,
        password: loginForm.elements.password.value
      })
    });
    loginForm.reset();
    await loadAdmin();
  } catch (error) {
    showError(error);
  }
});

lotForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/admin/lots", {
      method: "POST",
      body: new FormData(lotForm)
    });
    lotForm.reset();
    await loadAdmin();
    showAdminNotice("Item saved", "The auction item was added successfully.");
  } catch (error) {
    showError(error);
  }
});

logoutBtn.addEventListener("click", async () => {
  await api("/api/admin/logout", { method: "POST", body: "{}" });
  clearTimeout(adminTimeoutHandle);
  await loadAdmin();
});

notifyAuctionBtn?.addEventListener("click", async () => {
  const message = prompt("Notification message", "The next RSB auction is coming up. Open the auction page for the next live item.");
  if (message === null) return;
  try {
    const data = await api("/api/admin/notify-auction", {
      method: "POST",
      body: JSON.stringify({ message })
    });
    const count = Number(data.notification?.audienceCount || 0);
    alert(`Notification queued for ${count} signed-up participant${count === 1 ? "" : "s"}.`);
  } catch (error) {
    showError(error);
  }
});

notify15Btn?.addEventListener("click", async () => {
  if (!confirm("Send an auction starts in 15 minutes notification to all signed-up clients?")) return;
  try {
    const data = await api("/api/admin/notify-auction", {
      method: "POST",
      body: JSON.stringify({ message: "RSB Auctions starts in 15 minutes. Open the auction page and get ready for the next live item." })
    });
    const count = Number(data.notification?.audienceCount || 0);
    alert(`15 minute auction notification sent to ${count} signed-up client${count === 1 ? "" : "s"}.`);
  } catch (error) {
    showError(error);
  }
});

clearLiveItemsBtn?.addEventListener("click", async () => {
  if (!confirm("Clear all items currently showing on the client live auction page? Lots will not be deleted.")) return;
  try {
    const data = await api("/api/admin/clear-live-items", { method: "POST", body: "{}" });
    await loadAdmin();
    showAdminNotice("Live items cleared", `${Number(data.cleared || 0)} item${Number(data.cleared || 0) === 1 ? "" : "s"} removed from the client live board.`);
  } catch (error) {
    showError(error);
  }
});

nextAuctionForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!nextAuctionInput.value) {
    await saveNextAuction(0);
    return;
  }
  const timestamp = new Date(nextAuctionInput.value).getTime();
  if (!Number.isFinite(timestamp)) {
    alert("Please choose a valid date and time.");
    return;
  }
  await saveNextAuction(timestamp);
});

clearNextAuctionBtn?.addEventListener("click", async () => {
  nextAuctionInput.value = "";
  await saveNextAuction(0);
});

lotSearch?.addEventListener("input", () => render(latestAdminData));

closeEditLot?.addEventListener("click", () => editLotDialog.close());
editLotDialog?.querySelector("[data-close-edit]")?.addEventListener("click", () => editLotDialog.close());

editLotForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = {
    title: editLotForm.elements.title.value.trim(),
    description: editLotForm.elements.description.value.trim(),
    availableQuantity: Number(editLotForm.elements.availableQuantity.value) || 1,
    startingBid: Number(editLotForm.elements.startingBid.value) || 0
  };
  try {
    await api(`/api/admin/lots/${encodeURIComponent(editLotForm.elements.id.value)}/edit`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    editLotDialog.close();
    await loadAdmin();
    showAdminNotice("Setting saved", "Item changes were saved.");
  } catch (error) {
    showError(error);
  }
});

loadAdmin();
setInterval(loadAdmin, 2500);
