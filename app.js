/* =========================================================
   BOOKSPHERE - FRONTEND (connected to server.js API)
   All data lives on the server, so every browser sees the same data.
========================================================= */

"use strict";

const TOKEN_KEY = "booksphere_token";
const SUBJECTS = ["Programming", "Database", "Mathematics", "Physics", "Chemistry", "Electronics", "Other"];
const BRANCHES = ["CSE", "CSE AI/ML", "IT", "ECE", "Mechanical", "Other"];
const MS_PER_DAY = 24 * 60 * 60 * 1000;

let me = null;                       // logged-in user, from /api/auth/me
let books = [];                      // cached books
let members = [];                    // cached members (admin)
let issues = [];                     // cached issue records
let doubts = [];                     // cached doubt list
let currentSection = "dashboard";
let editingBookId = null;
let leaderboardPeriod = "week";

const $ = (id) => document.getElementById(id);

/* =========================================================
   API + HELPERS
========================================================= */

function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}

function setToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* storage blocked: user just has to log in again */ }
}

async function api(method, url, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error("Cannot reach the server. Is 'node server.js' running?");
  }

  let data = null;
  try { data = await res.json(); } catch { /* empty response */ }

  if (res.status === 401 && me) {
    setToken(null);
    location.reload();
    throw new Error("Session expired");
  }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[c]));
}

/* "YYYY-MM-DD" -> local Date (avoids the UTC shift of new Date("YYYY-MM-DD")) */
function parseYmd(value) {
  const [y, m, d] = String(value).split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fmtDay(value) {
  if (!value) return "-";
  return parseYmd(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function ymd(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function daysFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return ymd(d);
}

/* Days left until the due date (end of that day). Negative means overdue */
function daysLeft(dueDate) {
  const end = parseYmd(dueDate);
  end.setHours(23, 59, 59, 999);
  return Math.ceil((end - new Date()) / MS_PER_DAY);
}

function notify(text, type = "success") {
  let box = $("app-toast");
  if (!box) {
    box = document.createElement("div");
    box.id = "app-toast";
    document.body.appendChild(box);
  }
  box.className = `toast ${type}`;
  box.textContent = text;
  box.style.display = "block";
  clearTimeout(box._timer);
  box._timer = setTimeout(() => { box.style.display = "none"; }, 3200);
}

function openModal(id) {
  const modal = $(id);
  if (modal) modal.classList.add("show");
}

function closeModal(id) {
  const modal = $(id);
  if (modal) modal.classList.remove("show");
}

/* =========================================================
   LOGIN + SESSION
========================================================= */

function setupLogin() {
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorBox = $("login-error");
    errorBox.textContent = "";

    const role = document.querySelector('input[name="role"]:checked')?.value || "admin";
    try {
      const { token } = await api("POST", "/api/auth/login", {
        username: $("username").value.trim(),
        password: $("password").value,
        role
      });
      setToken(token);
      $("password").value = "";
      await startApp();
    } catch (err) {
      errorBox.textContent = err.message;
    }
  });
}

async function startApp() {
  me = await api("GET", "/api/auth/me");
  $("login-screen").style.display = "none";
  $("app").classList.remove("hidden");

  setProfile();
  setupNavForRole();
  populateDoubtOptions();
  showSection(me.role === "admin" ? "dashboard" : "student-dashboard");
}

async function logout() {
  try { await api("POST", "/api/auth/logout"); } catch { /* ignore */ }
  setToken(null);
  location.reload();
}

async function refreshMe() {
  me = await api("GET", "/api/auth/me");
  setProfile();
}

function setProfile() {
  const name = me.role === "admin" ? "Admin" : me.name;
  $("profile-name").textContent = name;
  $("profile-role").textContent = me.role === "admin"
    ? "Administrator"
    : `Student • ${me.roll} • ${me.totalPoints} pts`;
  const icon = document.querySelector(".profile-icon");
  if (icon) icon.textContent = (name.trim()[0] || "?").toUpperCase();
}

/* Students see only student pages; admins don't see the student dashboard */
function setupNavForRole() {
  const adminOnly = ["books", "members", "circulation"];
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const section = btn.dataset.section;
    btn.style.display = me.role === "student" && adminOnly.includes(section) ? "none" : "";
  });
  $("student-welcome").textContent = me.role === "student"
    ? `Welcome, ${me.name} (${me.roll}) • ${me.totalPoints} points`
    : "";
}

/* =========================================================
   NAVIGATION
========================================================= */

const SECTION_TITLES = {
  dashboard: ["Dashboard", "Welcome to your library management system"],
  "student-dashboard": ["Student Dashboard", "Your books and library"],
  books: ["Books", "Manage all books in your library"],
  members: ["Members", "Manage registered students"],
  circulation: ["Book Circulation", "Issue and return books"],
  doubts: ["Doubt Corner", "Ask questions and help your classmates"],
  leaderboard: ["Leaderboard", "Top helpers for the selected period"]
};

function showSection(name) {
  if (!me) return;
  if (me.role === "student" && (name === "dashboard" || ["books", "members", "circulation"].includes(name))) {
    name = "student-dashboard";
  }
  if (me.role === "admin" && name === "student-dashboard") name = "dashboard";

  currentSection = name;

  document.querySelectorAll(".section").forEach((s) => s.classList.toggle("active", s.id === name));
  const navName = name === "student-dashboard" ? "dashboard" : name;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.section === navName));

  const [title, subtitle] = SECTION_TITLES[name] || ["", ""];
  $("page-title").textContent = title;
  $("page-subtitle").textContent = subtitle;

  loadSection(name);
}

async function loadSection(name) {
  try {
    if (name === "dashboard") await renderAdminDashboard();
    if (name === "student-dashboard") await renderStudentDashboard();
    if (name === "books") await loadBooks();
    if (name === "members") await loadMembers();
    if (name === "circulation") await loadCirculation();
    if (name === "doubts") await loadDoubts();
    if (name === "leaderboard") await loadLeaderboard(leaderboardPeriod);
  } catch (err) {
    notify(err.message, "error");
  }
}

/* =========================================================
   ADMIN DASHBOARD
========================================================= */

async function renderAdminDashboard() {
  const [stats, bookList] = await Promise.all([
    api("GET", "/api/dashboard"),
    api("GET", "/api/books")
  ]);
  books = bookList;

  $("total-books").textContent = stats.totalBooks;
  $("available-books").textContent = stats.availableBooks;
  $("issued-books").textContent = stats.issuedBooks;
  $("total-members").textContent = stats.totalMembers;
  $("overdue-books").textContent = stats.overdueBooks;
  $("total-fine").textContent = `₹${stats.pendingFine}`;

  const recent = [...books].reverse().slice(0, 5);
  $("recent-books").innerHTML = recent.length === 0
    ? `<p class="empty-message">No books added yet.</p>`
    : recent.map((b) => `
        <div class="recent-book">
          <div class="book-info">
            <div class="book-icon">📖</div>
            <div>
              <strong>${esc(b.title)}</strong>
              <span>${esc(b.author)}</span>
            </div>
          </div>
          <span class="status ${b.availableCopies > 0 ? "available" : "issued"}">
            ${b.availableCopies > 0 ? "Available" : "Issued"}
          </span>
        </div>`).join("");
}

/* =========================================================
   STUDENT DASHBOARD
========================================================= */

async function renderStudentDashboard() {
  const [myIssues, bookList] = await Promise.all([
    api("GET", "/api/issues"),
    api("GET", "/api/books")
  ]);
  issues = myIssues;
  books = bookList;

  const active = issues.filter((i) => i.status === "ISSUED");
  const dueSoon = active.filter((i) => i.overdueDays === 0 && daysLeft(i.dueDate) <= 3).length;
  const fine = active.reduce((sum, i) => sum + i.fine, 0);

  $("my-books").textContent = active.length;
  $("my-due").textContent = dueSoon;
  $("my-fine").textContent = `₹${fine}`;

  $("my-books-list").innerHTML = active.length === 0
    ? `<div class="empty-message">📚 You don't have any books issued currently.</div>`
    : active.map((i) => `
        <div class="recent-book">
          <div class="book-info">
            <div class="book-icon">📖</div>
            <div>
              <strong>${esc(i.bookTitle)}</strong>
              <span>${i.overdueDays > 0 ? `Overdue by ${i.overdueDays} day(s) • Fine ₹${i.fine}` : "On time"}</span>
            </div>
          </div>
          <span class="status ${i.overdueDays > 0 ? "overdue" : "issued"}">Due: ${fmtDay(i.dueDate)}</span>
        </div>`).join("");

  renderBrowse();
}

function renderBrowse() {
  const search = ($("student-search")?.value || "").toLowerCase().trim();
  const available = books.filter((b) =>
    b.availableCopies > 0 &&
    (b.title.toLowerCase().includes(search) || b.author.toLowerCase().includes(search))
  );

  $("student-available-books").innerHTML = available.length === 0
    ? `<div class="empty-message">No available books found.</div>`
    : available.map((b) => `
        <div class="recent-book">
          <div class="book-info">
            <div class="book-icon">📖</div>
            <div>
              <strong>${esc(b.title)}</strong>
              <span>${esc(b.author)} • ${esc(b.category)} • Rack ${esc(b.rack)}</span>
            </div>
          </div>
          <span class="status available">${b.availableCopies} Available</span>
        </div>`).join("");
}

/* =========================================================
   BOOKS (admin)
========================================================= */

async function loadBooks() {
  books = await api("GET", "/api/books");
  renderBooks();
}

function renderBooks() {
  const search = ($("book-search")?.value || "").toLowerCase().trim();
  const category = $("category-filter")?.value || "all";

  const filtered = books.filter((b) =>
    (b.title.toLowerCase().includes(search) ||
     b.author.toLowerCase().includes(search) ||
     b.id.toLowerCase().includes(search)) &&
    (category === "all" || b.category === category)
  );

  $("books-table").innerHTML = filtered.length === 0
    ? `<tr><td colspan="7"><div class="empty-message">No books found.</div></td></tr>`
    : filtered.map((b) => `
        <tr>
          <td><strong>${esc(b.id)}</strong></td>
          <td><strong>${esc(b.title)}</strong></td>
          <td>${esc(b.author)}</td>
          <td>${esc(b.category)}</td>
          <td>
            <span class="status ${b.availableCopies > 0 ? "available" : "issued"}">${b.availableCopies} Available</span>
            <small>/ ${b.totalCopies}</small>
          </td>
          <td>Rack ${esc(b.rack)}</td>
          <td>
            <button class="action-btn" onclick="editBook('${esc(b.id)}')">Edit</button>
            <button class="action-btn delete-btn" onclick="deleteBook('${esc(b.id)}')">Delete</button>
          </td>
        </tr>`).join("");
}

function openBookModal() {
  editingBookId = null;
  $("book-form").reset();
  $("book-modal").querySelector(".modal-header h2").textContent = "Add Book";
  openModal("book-modal");
}

function editBook(id) {
  const book = books.find((b) => b.id === id);
  if (!book) return;
  editingBookId = id;
  $("book-title").value = book.title;
  $("book-author").value = book.author;
  $("book-category").value = book.category;
  $("book-copies").value = book.totalCopies;
  $("book-rack").value = book.rack;
  $("book-modal").querySelector(".modal-header h2").textContent = "Edit Book";
  openModal("book-modal");
}

async function deleteBook(id) {
  const book = books.find((b) => b.id === id);
  if (!book || !confirm(`Delete "${book.title}"?`)) return;
  try {
    await api("DELETE", `/api/books/${id}`);
    notify("Book deleted");
    await loadBooks();
  } catch (err) {
    notify(err.message, "error");
  }
}

function setupBookForm() {
  $("book-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      title: $("book-title").value,
      author: $("book-author").value,
      category: $("book-category").value,
      totalCopies: $("book-copies").value,
      rack: $("book-rack").value
    };
    try {
      if (editingBookId) await api("PUT", `/api/books/${editingBookId}`, payload);
      else await api("POST", "/api/books", payload);
      closeModal("book-modal");
      notify(editingBookId ? "Book updated" : "Book added successfully!");
      editingBookId = null;
      await loadBooks();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

/* =========================================================
   MEMBERS (admin)
========================================================= */

async function loadMembers() {
  members = await api("GET", "/api/members");
  renderMembers();
}

function renderMembers() {
  $("members-table").innerHTML = members.length === 0
    ? `<tr><td colspan="6"><div class="empty-message">No members registered yet.</div></td></tr>`
    : members.map((m) => `
        <tr>
          <td><strong>${esc(m.id)}</strong></td>
          <td><strong>${esc(m.name)}</strong></td>
          <td>${esc(m.roll)}</td>
          <td>${esc(m.branch)}</td>
          <td>${esc(m.contact)}</td>
          <td>
            <span class="status ${m.activeIssues ? "issued" : "available"}">${m.activeIssues} Book(s) Issued</span>
            ${m.activeIssues === 0 ? `<button class="action-btn delete-btn" onclick="deleteMember('${esc(m.id)}')">Delete</button>` : ""}
          </td>
        </tr>`).join("");
}

function openMemberModal() {
  $("member-form").reset();
  openModal("member-modal");
}

async function deleteMember(id) {
  const member = members.find((m) => m.id === id);
  if (!member || !confirm(`Delete member "${member.name}"?`)) return;
  try {
    await api("DELETE", `/api/members/${id}`);
    notify("Member deleted");
    await loadMembers();
  } catch (err) {
    notify(err.message, "error");
  }
}

function setupMemberForm() {
  $("member-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const roll = $("member-roll").value.trim();
    try {
      await api("POST", "/api/members", {
        name: $("member-name").value,
        roll,
        branch: $("member-branch").value,
        contact: $("member-contact").value
      });
      closeModal("member-modal");
      alert(`Member added successfully!\n\nStudent login:\nRoll No: ${roll}\nPassword: student123`);
      await loadMembers();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

/* =========================================================
   CIRCULATION (admin)
========================================================= */

async function loadCirculation() {
  issues = await api("GET", "/api/issues");
  renderCirculation();
}

function renderCirculation() {
  $("circulation-table").innerHTML = issues.length === 0
    ? `<tr><td colspan="7"><div class="empty-message">No circulation records yet.</div></td></tr>`
    : issues.map((i) => {
        const overdue = i.status === "ISSUED" && i.overdueDays > 0;
        const statusClass = i.status === "RETURNED" ? "returned" : overdue ? "overdue" : "issued";
        const statusText = i.status === "RETURNED" ? "Returned" : overdue ? "Overdue" : "Issued";
        return `
          <tr>
            <td>${esc(i.bookTitle)}</td>
            <td>${esc(i.memberName)} <small>(${esc(i.memberRoll)})</small></td>
            <td>${fmtDay(i.issueDate)}</td>
            <td>${fmtDay(i.dueDate)}</td>
            <td><span class="status ${statusClass}">${statusText}</span></td>
            <td>₹${i.fine}</td>
            <td>${i.status === "ISSUED"
              ? `<button class="action-btn" onclick="returnIssue('${esc(i.id)}')">Return</button>`
              : "<span>Completed</span>"}</td>
          </tr>`;
      }).join("");
}

async function openIssueModal() {
  try {
    const [bookList, memberList] = await Promise.all([
      api("GET", "/api/books"),
      api("GET", "/api/members")
    ]);
    books = bookList;
    members = memberList;

    $("issue-book").innerHTML = `<option value="">Select Book</option>` +
      books.filter((b) => b.availableCopies > 0)
        .map((b) => `<option value="${esc(b.id)}">${esc(b.title)} — ${b.availableCopies} available</option>`)
        .join("");

    $("issue-member").innerHTML = `<option value="">Select Member</option>` +
      members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} — ${esc(m.roll)} (${m.activeIssues} issued)</option>`)
        .join("");

    $("issue-form").reset();
    $("due-date").value = daysFromNow(14);
    openModal("issue-modal");
  } catch (err) {
    notify(err.message, "error");
  }
}

function setupIssueForm() {
  $("issue-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("POST", "/api/issues", {
        bookId: $("issue-book").value,
        memberId: $("issue-member").value,
        dueDate: $("due-date").value
      });
      closeModal("issue-modal");
      notify("Book issued successfully!");
      if (currentSection === "circulation") await loadCirculation();
      if (currentSection === "dashboard") await renderAdminDashboard();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

async function returnIssue(id) {
  if (!confirm("Mark this book as returned?")) return;
  try {
    const { fine } = await api("POST", `/api/issues/${id}/return`);
    notify(fine > 0 ? `Book returned. Fine: ₹${fine}` : "Book returned on time!");
    await loadCirculation();
  } catch (err) {
    notify(err.message, "error");
  }
}

/* =========================================================
   DOUBT CORNER (students + admin can view)
========================================================= */

function populateDoubtOptions() {
  const subjectOptions = SUBJECTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
  $("doubt-subject-filter").innerHTML = `<option value="">All subjects</option>${subjectOptions}`;
  $("doubt-branch-filter").innerHTML = `<option value="">All branches</option>` +
    BRANCHES.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
  $("ask-subject").innerHTML = `<option value="">Select subject</option>${subjectOptions}`;

  const isStudent = me.role === "student";
  $("ask-btn-wrap").style.display = isStudent ? "" : "none";

  /* Admin only views doubts and the leaderboard. "My doubts" is for students */
  const mineToggle = document.querySelector(".mine-toggle");
  if (mineToggle) mineToggle.style.display = isStudent ? "" : "none";
  $("doubt-mine-filter").checked = false;
}

async function loadDoubts() {
  const params = new URLSearchParams({
    subject: $("doubt-subject-filter").value,
    branch: $("doubt-branch-filter").value,
    status: $("doubt-status-filter").value,
    mine: $("doubt-mine-filter").checked ? "1" : "0"
  });
  doubts = await api("GET", `/api/doubts?${params}`);
  renderDoubts();
}

function renderDoubts() {
  const list = $("doubts-list");
  if (doubts.length === 0) {
    list.innerHTML = `<div class="panel empty-message">No doubts match these filters yet. Be the first to ask!</div>`;
    return;
  }
  list.innerHTML = doubts.map((d) => `
    <div class="doubt-card" onclick="openDoubt(${d.id})">
      <div class="doubt-top">
        <span class="chip">${esc(d.subject)}</span>
        <span class="chip">${esc(d.branch)}</span>
        <span class="status ${d.status === "SOLVED" ? "available" : "issued"}">${d.status === "SOLVED" ? "Solved" : "Open"}</span>
        ${d.isMine ? `<span class="chip mine">Your doubt</span>` : ""}
      </div>
      <h3>${esc(d.title)}</h3>
      <p class="doubt-meta">${esc(d.authorName)} • ${fmtDateTime(d.createdAt)} • 💬 ${d.answerCount} answer(s)</p>
    </div>`).join("");
}

function openAskModal() {
  $("ask-form").reset();
  openModal("ask-modal");
}

function setupAskForm() {
  $("ask-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("POST", "/api/doubts", {
        subject: $("ask-subject").value,
        title: $("ask-title").value,
        body: $("ask-body").value
      });
      closeModal("ask-modal");
      notify("Your doubt is posted!");
      await loadDoubts();
    } catch (err) {
      notify(err.message, "error");
    }
  });
}

let openDoubtId = null;
let aiPolls = 0;

async function openDoubt(id) {
  try {
    const d = await api("GET", `/api/doubts/${id}`);
    if (openDoubtId !== id) aiPolls = 0;
    openDoubtId = id;
    renderDoubtDetail(d);
    openModal("doubt-modal");

    /* While the AI is still checking an answer, refresh the box a few times */
    const pending = d.answers.some((a) => a.ai && a.ai.status === "PENDING");
    if (pending && aiPolls < 10) {
      aiPolls++;
      setTimeout(() => {
        if (openDoubtId === id && $("doubt-modal").classList.contains("show")) openDoubt(id);
      }, 3000);
    }
  } catch (err) {
    notify(err.message, "error");
  }
}

function starsText(n) {
  return n ? "★".repeat(n) + "☆".repeat(5 - n) : "Not rated yet";
}

const AI_LABELS = {
  correct: "Looks correct",
  partially_correct: "Partly correct",
  incorrect: "Looks incorrect"
};

function aiBox(ai) {
  if (ai.status === "PENDING") {
    return `<div class="ai-box pending">🤖 AI is checking this answer...</div>`;
  }
  if (ai.status === "FAILED") {
    return `<div class="ai-box failed">🤖 ${esc(ai.reason)}</div>`;
  }
  return `
    <div class="ai-box ${esc(ai.verdict)}">
      🤖 AI check: <strong>${esc(AI_LABELS[ai.verdict] || ai.verdict)}</strong>
      (${ai.score}/100), suggests ${ai.suggestedStars}★
      <div class="ai-reason">${esc(ai.reason)}</div>
    </div>`;
}

function renderDoubtDetail(d) {
  const answersHtml = d.answers.length === 0
    ? `<p class="empty-message">No answers yet.</p>`
    : d.answers.map((a) => `
        <div class="answer-card ${a.isBest ? "best" : ""}">
          <div class="answer-head">
            <strong>${esc(a.authorName)}</strong>
            <small>${esc(a.authorBranch)} • ${fmtDateTime(a.createdAt)}</small>
            ${a.isBest ? `<span class="chip best-chip">🏆 Best answer</span>` : ""}
          </div>
          ${a.ai ? aiBox(a.ai) : ""}
          <p class="answer-body">${esc(a.body)}</p>
          <div class="answer-foot">
            <span class="stars">${starsText(a.stars)}</span>
            ${d.isOwner ? `
              <div class="rate-row">
                ${[1, 2, 3, 4, 5].map((n) => `
                  <button class="star-btn ${a.stars === n ? "on" : ""} ${a.ai && a.ai.suggestedStars === n ? "suggested" : ""}"
                    title="${a.ai && a.ai.suggestedStars === n ? "AI suggests this" : ""}"
                    onclick="rateAnswer(${d.id}, ${a.id}, ${n})">${n}★</button>`).join("")}
                <button class="action-btn" ${a.isBest ? "disabled" : ""}
                  onclick="chooseBest(${d.id}, ${a.id})">${a.isBest ? "Best ✓" : "Mark best"}</button>
              </div>` : ""}
          </div>
        </div>`).join("");

  let footer = "";
  if (d.isOwner) {
    footer = `
      <p class="hint">You asked this doubt. Rate the answers to give points, and mark the most helpful one as best.
      The AI check is only a suggestion (it can be wrong), so you decide the final rating.</p>
      ${d.aiEnabled ? "" : `<p class="hint">AI check is off on this server right now.</p>`}`;
  } else if (me.role === "student") {
    footer = `
      <div class="answer-form">
        <label>Your answer</label>
        <textarea id="answer-body" rows="4" maxlength="2000" placeholder="Explain it step by step..."></textarea>
        <div class="modal-actions">
          <button class="primary" onclick="submitAnswer(${d.id})">Post Answer</button>
        </div>
      </div>`;
  }

  $("doubt-content").innerHTML = `
    <div class="doubt-detail">
      <div class="doubt-top">
        <span class="chip">${esc(d.subject)}</span>
        <span class="chip">${esc(d.branch)}</span>
        <span class="status ${d.status === "SOLVED" ? "available" : "issued"}">${d.status === "SOLVED" ? "Solved" : "Open"}</span>
      </div>
      <h3>${esc(d.title)}</h3>
      <p class="doubt-meta">Asked by ${esc(d.authorName)} • ${fmtDateTime(d.createdAt)}</p>
      <p class="question-body">${esc(d.body)}</p>
      <h4 class="answers-title">${d.answers.length} answer(s)</h4>
      ${answersHtml}
      ${footer}
    </div>`;
}

async function submitAnswer(doubtId) {
  const body = $("answer-body").value.trim();
  if (!body) return notify("Please write an answer first", "error");
  try {
    await api("POST", `/api/doubts/${doubtId}/answers`, { body });
    notify("Answer posted!");
    await openDoubt(doubtId);
    await loadDoubts();
  } catch (err) {
    notify(err.message, "error");
  }
}

async function rateAnswer(doubtId, answerId, stars) {
  try {
    const { pointsAwarded } = await api("POST", `/api/doubts/${doubtId}/answers/${answerId}/rate`, { stars });
    notify(`Rated ${stars}★. Author gets ${pointsAwarded} point(s).`);
    await refreshMe();
    await openDoubt(doubtId);
  } catch (err) {
    notify(err.message, "error");
  }
}

async function chooseBest(doubtId, answerId) {
  if (!confirm("Mark this as the best answer? This closes the doubt and gives the author a bonus.")) return;
  try {
    await api("POST", `/api/doubts/${doubtId}/answers/${answerId}/best`);
    notify("Best answer chosen. Doubt marked as solved!");
    await refreshMe();
    await openDoubt(doubtId);
    await loadDoubts();
  } catch (err) {
    notify(err.message, "error");
  }
}

/* =========================================================
   LEADERBOARD
========================================================= */

async function loadLeaderboard(period = leaderboardPeriod) {
  leaderboardPeriod = period;
  document.querySelectorAll(".lb-tab").forEach((t) => t.classList.toggle("active", t.dataset.period === period));

  const { rows } = await api("GET", `/api/leaderboard?period=${period}`);
  $("leaderboard-table").innerHTML = rows.length === 0
    ? `<tr><td colspan="4"><div class="empty-message">No points yet in this period. Answer a doubt to get on the board!</div></td></tr>`
    : rows.map((r) => `
        <tr class="${r.isMe ? "me-row" : ""}">
          <td><strong>${r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : "#" + r.rank}</strong></td>
          <td>${esc(r.name)}${r.isMe ? " <small>(you)</small>" : ""}</td>
          <td>${esc(r.branch)}</td>
          <td><strong>${r.points}</strong></td>
        </tr>`).join("");
}

/* =========================================================
   MODALS, FILTERS, NAVIGATION, THEME
========================================================= */

function setupModalClosing() {
  document.querySelectorAll(".modal").forEach((modal) => {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.remove("show");
    });
  });
}

function setupFilters() {
  $("doubt-subject-filter").addEventListener("change", loadDoubts);
  $("doubt-branch-filter").addEventListener("change", loadDoubts);
  $("doubt-status-filter").addEventListener("change", loadDoubts);
  $("doubt-mine-filter").addEventListener("change", loadDoubts);

  document.querySelectorAll(".lb-tab").forEach((tab) => {
    tab.addEventListener("click", () => loadLeaderboard(tab.dataset.period));
  });

  $("student-search").addEventListener("input", renderBrowse);
}

function setupNavigation() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => showSection(btn.dataset.section));
  });
}

function loadTheme() {
  const dark = localStorage.getItem("booksphere_theme") === "dark";
  document.body.classList.toggle("dark", dark);
  const button = $("theme-btn");
  if (button) button.textContent = dark ? "☀️" : "🌙";
}

function toggleTheme() {
  const dark = document.body.classList.toggle("dark");
  localStorage.setItem("booksphere_theme", dark ? "dark" : "light");
  $("theme-btn").textContent = dark ? "☀️" : "🌙";
}

/* =========================================================
   BOOT
========================================================= */

document.addEventListener("DOMContentLoaded", async () => {
  loadTheme();
  setupLogin();
  setupNavigation();
  setupBookForm();
  setupMemberForm();
  setupIssueForm();
  setupAskForm();
  setupFilters();
  setupModalClosing();

  if (getToken()) {
    try {
      await startApp();
      return;
    } catch {
      setToken(null);
    }
  }
  $("login-screen").style.display = "flex";
});
