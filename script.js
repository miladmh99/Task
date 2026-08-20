// Grab all UI elements once so we can reuse them.
const form = document.querySelector("#task-form");
const input = document.querySelector("#task-input");
const list = document.querySelector("#task-list");
const filters = document.querySelector("#filters");
const emptyState = document.querySelector("#empty-state");
const clearDoneButton = document.querySelector("#clear-done");
const liveTime = document.querySelector("#live-time");
const activeCount = document.querySelector("#active-count");
const doneCount = document.querySelector("#done-count");
const streakCount = document.querySelector("#streak-count");
const motivation = document.querySelector("#motivation");
const dueInput = document.querySelector("#task-due");
const reminderInput = document.querySelector("#task-reminder");
const formHint = document.querySelector("#form-hint");

// Storage keys and reusable time constants.
const STORAGE_KEY = "nova-tasks-v1";
const STREAK_KEY = "nova-task-streak-v1";
const HOUR_MS = 1000 * 60 * 60;
// Browser timers become unreliable above the signed 32-bit timeout limit.
const MAX_TIMEOUT_MS = 2_147_000_000;
const MOTIVATION_QUOTES = [
  "One task at a time. You got this.",
  "Quick win first, big win next.",
  "Lock in for 20 minutes and finish one thing.",
  "Done list looking clean.",
  "Keep the streak alive today.",
];

/**
 * @typedef {Object} Task
 * @property {string} id
 * @property {string} title
 * @property {boolean} done
 * @property {number} createdAt
 * @property {number | null} dueAt
 * @property {number} reminderOffsetMinutes
 * @property {boolean} reminderSent
 */

/** @typedef {{days: number, lastCompletedDay: string}} Streak */

/** @type {Task[]} */
let tasks = loadTasks();
// Current selected list filter.
let filter = "all";
/** @type {Streak} */
let streak = loadStreak();
// Maps task ids to active reminder timers.
const reminderTimers = new Map();

// Initial app startup render.
render();
startLiveClock();
scheduleAllReminders();

// Create a new task from form input.
form.addEventListener("submit", (event) => {
  event.preventDefault();

  const title = input.value.trim();
  if (!title) {
    input.classList.add("is-invalid");
    if (dueInput) dueInput.classList.remove("is-invalid");
    input.focus();
    setFormHint("Type a task first.");
    window.setTimeout(() => input.classList.remove("is-invalid"), 260);
    return;
  }

  const dueAt = parseDueDate();
  const reminderOffsetMinutes = Number(reminderInput?.value || 0);

  if (dueInput?.value && !dueAt) {
    dueInput.classList.add("is-invalid");
    setFormHint("That date/time looks invalid.");
    return;
  }
  if (dueInput) dueInput.classList.remove("is-invalid");

  if (dueAt) {
    const remindAt = dueAt - reminderOffsetMinutes * 60 * 1000;
    if (remindAt <= Date.now()) {
      dueInput.classList.add("is-invalid");
      setFormHint("Choose a later date and time for that reminder.");
      return;
    }

    // Notification permission must be requested from a user action. The app
    // still shows an in-page reminder if permission is not granted.
    requestNotificationPermission();
  }

  tasks.unshift({
    id: crypto.randomUUID(),
    title,
    done: false,
    createdAt: Date.now(),
    dueAt,
    reminderOffsetMinutes,
    reminderSent: false,
  });

  input.value = "";
  if (dueInput) dueInput.value = "";
  if (reminderInput) reminderInput.value = "0";
  setFormHint(dueAt ? "Task added. Reminder is set." : "Task added.");
  persistAndRender();
});

// Change current filter chip.
filters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;

  filter = button.dataset.filter;
  [...filters.children].forEach((node) => node.classList.remove("is-active"));
  [...filters.children].forEach((node) =>
    node.setAttribute("aria-pressed", "false"),
  );
  button.classList.add("is-active");
  button.setAttribute("aria-pressed", "true");
  render();
});

// Delete a single task.
list.addEventListener("click", (event) => {
  const item = event.target.closest(".task-item");
  if (!item) return;

  const id = item.dataset.id;
  if (!id) return;

  if (event.target.matches(".task-item__delete")) {
    clearReminder(id);
    tasks = tasks.filter((task) => task.id !== id);
    persistAndRender();
  }
});

// Toggle task completion.
list.addEventListener("change", (event) => {
  if (!event.target.matches(".task-item__check")) return;

  const item = event.target.closest(".task-item");
  if (!item) return;

  const id = item.dataset.id;
  const willBeDone = event.target.checked;
  const checkbox = event.target;

  tasks = tasks.map((task) =>
    task.id === id ? { ...task, done: willBeDone } : task,
  );

  if (willBeDone) {
    launchConfetti(checkbox);
    registerCompletion();
  }

  persistAndRender();
});

// Remove every completed task in one click.
clearDoneButton.addEventListener("click", () => {
  tasks = tasks.filter((task) => !task.done);
  persistAndRender();
});

// Return tasks based on active filter state.
function getVisibleTasks() {
  if (filter === "active") return tasks.filter((task) => !task.done);
  if (filter === "done") return tasks.filter((task) => task.done);
  return tasks;
}

// Render task list and all dynamic UI blocks.
function render() {
  const visibleTasks = getVisibleTasks();
  const now = Date.now();

  list.innerHTML = visibleTasks
    .map(
      (task) => `
      <li class="task-item ${task.done ? "done" : ""} ${getDueState(task, now)}" data-id="${task.id}">
        <div class="task-item__left">
          <input
            class="task-item__check"
            type="checkbox"
            aria-label="Mark task complete"
            ${task.done ? "checked" : ""}
          />
          <div class="task-item__text">
            <div class="task-item__title">${escapeHtml(task.title)}</div>
            <div class="task-item__time">${formatTaskTime(task.createdAt)}</div>
            ${
              task.dueAt
                ? `<div class="task-item__due">${formatDueTime(task.dueAt, task.done, now)}</div>`
                : ""
            }
          </div>
        </div>
        <button
          class="task-item__delete"
          type="button"
          aria-label="Delete task"
        >Delete</button>
      </li>
    `,
    )
    .join("");

  emptyState.style.display = visibleTasks.length ? "none" : "block";
  renderStats();
  renderMotivation();
  scheduleAllReminders();
}

// Save tasks to localStorage, then update UI.
function persistAndRender() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  render();
}

// Load saved tasks and normalize old or invalid values.
function loadTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (task) =>
          task &&
          typeof task.id === "string" &&
          typeof task.title === "string" &&
          typeof task.done === "boolean",
      )
      .map((task) => ({
        ...task,
        createdAt: Number.isFinite(Number(task.createdAt))
          ? Number(task.createdAt)
          : Date.now(),
        dueAt:
          task.dueAt !== null && Number.isFinite(Number(task.dueAt))
            ? Number(task.dueAt)
            : null,
        reminderOffsetMinutes: Number.isFinite(Number(task.reminderOffsetMinutes))
          ? Number(task.reminderOffsetMinutes)
          : 0,
        reminderSent: Boolean(task.reminderSent),
      }));
  } catch {
    return [];
  }
}

// Escape user text before putting it into HTML.
function escapeHtml(value) {
  const node = document.createElement("div");
  node.innerText = value;
  return node.innerHTML;
}

// Display creation timestamp in readable format.
function formatTaskTime(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Just now";

  return date.toLocaleString([], {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Render live date/time at top of the app.
function startLiveClock() {
  if (!liveTime) return;

  const updateClock = () => {
    liveTime.textContent = new Date().toLocaleString([], {
      weekday: "long",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  updateClock();
  setInterval(updateClock, 1000 * 30);
}

// Show a short confetti burst when checking a task done.
function launchConfetti(anchorElement) {
  if (!anchorElement) return;

  const rect = anchorElement.getBoundingClientRect();
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;
  const colors = ["#85e7ff", "#8ba3ff", "#a8ffd8", "#ffd38b", "#ff8fa3"];

  for (let index = 0; index < 12; index += 1) {
    const piece = document.createElement("span");
    const angle = (Math.PI * 2 * index) / 12;
    const distance = 24 + Math.random() * 28;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    const rotation = `${80 + Math.random() * 220}deg`;

    piece.className = "confetti-piece";
    piece.style.left = `${originX}px`;
    piece.style.top = `${originY}px`;
    piece.style.backgroundColor = colors[index % colors.length];
    piece.style.setProperty("--dx", `${dx}px`);
    piece.style.setProperty("--dy", `${dy}px`);
    piece.style.setProperty("--rot", rotation);

    document.body.appendChild(piece);
    window.setTimeout(() => piece.remove(), 650);
  }
}

// Parse due date input from datetime-local field.
function parseDueDate() {
  if (!dueInput || !dueInput.value) return null;
  const parsed = new Date(dueInput.value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

// Build a due label including Soon/Overdue hints.
function formatDueTime(timestamp, done, nowMs) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Due date not available";
  const statusPrefix = done ? "Was due" : "Due";
  const dueText = date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  if (!done && timestamp < nowMs) return `${statusPrefix}: ${dueText} (Overdue)`;
  if (!done && timestamp - nowMs <= HOUR_MS) return `${statusPrefix}: ${dueText} (Soon)`;
  return `${statusPrefix}: ${dueText}`;
}

// Return task urgency class used by CSS.
function getDueState(task, nowMs) {
  if (!task.dueAt || task.done) return "";
  if (task.dueAt < nowMs) return "overdue";
  if (task.dueAt - nowMs <= HOUR_MS) return "due-soon";
  return "";
}

// Keep reminder timers synced with current task data.
function scheduleAllReminders() {
  reminderTimers.forEach((timerId, id) => {
    if (!tasks.some((task) => task.id === id)) {
      clearTimeout(timerId);
      reminderTimers.delete(id);
    }
  });

  tasks.forEach((task) => {
    scheduleReminder(task);
  });
}

// Set reminder timeout for one task.
function scheduleReminder(task) {
  if (!task || task.done || task.reminderSent || !task.dueAt) {
    clearReminder(task?.id);
    return;
  }

  const remindAt = task.dueAt - task.reminderOffsetMinutes * 60 * 1000;
  const delay = remindAt - Date.now();

  clearReminder(task.id);
  if (delay <= 0) {
    triggerReminder(task.id);
    return;
  }

  const timeoutId = window.setTimeout(() => {
    const latestTask = tasks.find((item) => item.id === task.id);
    if (!latestTask) return;

    if (Date.now() >= remindAt) {
      triggerReminder(task.id);
    } else {
      scheduleReminder(latestTask);
    }
  }, Math.min(delay, MAX_TIMEOUT_MS));

  reminderTimers.set(task.id, timeoutId);
}

// Cancel reminder timeout for a task.
function clearReminder(taskId) {
  if (!taskId || !reminderTimers.has(taskId)) return;
  clearTimeout(reminderTimers.get(taskId));
  reminderTimers.delete(taskId);
}

// Fire reminder message and mark it as sent.
function triggerReminder(taskId) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || task.done || task.reminderSent) return;

  const message = `Reminder: ${task.title}`;
  void sendNotification(message);
  setFormHint(message);

  tasks = tasks.map((item) =>
    item.id === taskId ? { ...item, reminderSent: true } : item,
  );
  persistAndRender();
}

// Ask for notification access only while handling the form submission click.
function requestNotificationPermission() {
  if (!("Notification" in window) || Notification.permission !== "default") {
    return;
  }
  void Notification.requestPermission();
}

// Send a browser notification when permission was previously granted.
function sendNotification(message) {
  if (!("Notification" in window)) return;

  if (Notification.permission === "granted") {
    new Notification("Nova Tasks", { body: message });
  }
}

// Update helper text under the composer form.
function setFormHint(message) {
  if (!formHint) return;
  formHint.textContent = message;
}

// Update top dashboard counts.
function renderStats() {
  if (!activeCount || !doneCount || !streakCount) return;

  const done = tasks.filter((task) => task.done).length;
  const active = tasks.length - done;

  activeCount.textContent = String(active);
  doneCount.textContent = String(done);
  streakCount.textContent = `${streak.days} day${streak.days === 1 ? "" : "s"}`;
}

// Show rotating motivational feedback.
function renderMotivation() {
  if (!motivation) return;

  if (!tasks.length) {
    motivation.textContent = "Start with one small task.";
    return;
  }

  const allDone = tasks.length > 0 && tasks.every((task) => task.done);
  if (allDone) {
    motivation.textContent = "Everything done. Nice.";
    return;
  }

  const index = tasks.length % MOTIVATION_QUOTES.length;
  motivation.textContent = MOTIVATION_QUOTES[index];
}

// Increment streak if user completed at least one task today.
function registerCompletion() {
  const today = getDayStamp(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = getDayStamp(yesterdayDate);

  if (streak.lastCompletedDay === today) return;

  if (streak.lastCompletedDay === yesterday) {
    streak.days += 1;
  } else {
    streak.days = 1;
  }

  streak.lastCompletedDay = today;
  localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
}

// Load streak safely from local storage.
function loadStreak() {
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    if (!raw) return { days: 0, lastCompletedDay: "" };
    const parsed = JSON.parse(raw);

    if (
      !parsed ||
      typeof parsed.days !== "number" ||
      typeof parsed.lastCompletedDay !== "string"
    ) {
      return { days: 0, lastCompletedDay: "" };
    }

    return {
      days: Math.max(0, Math.floor(parsed.days)),
      lastCompletedDay: parsed.lastCompletedDay,
    };
  } catch {
    return { days: 0, lastCompletedDay: "" };
  }
}

// Build YYYY-MM-DD stamp for streak comparisons.
function getDayStamp(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
