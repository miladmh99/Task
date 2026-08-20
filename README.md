# Nova Tasks

Nova Tasks is a browser-based task manager I built as a class project. It uses plain HTML, CSS and JavaScript, with no framework or external API.

## Features

- Add, complete, delete and filter tasks
- Set due dates and reminder times
- Keep tasks and completion streaks in browser `localStorage`
- Show active, completed and overdue task counts
- Display an in-page reminder, with optional browser notifications
- Responsive layout for desktop and mobile screens

## Run locally

Clone or download this repository, then open `index.html` in a modern browser. No installation or account is required.

Browser notifications are optional. They work only while the page is open and after the user grants notification permission. Task information remains in the browser and is not sent to a server.

## Project structure

```text
index.html   Page structure and accessible form controls
styles.css   Responsive layout, colours and animations
script.js    Task state, filters, reminders and local storage
```

## Technical notes

- User-entered task titles are escaped before being inserted into the page.
- Long reminders are rescheduled in safe intervals to avoid browser timeout limits.
- Invalid or old saved data is normalised when the app starts.
- Streak dates use local calendar days so daylight-saving changes do not break the count.

## What I practised

This project helped me practise DOM events, form validation, arrays, date handling, browser storage, responsive CSS and accessible controls.

## Known limitation

Because this is a client-side project, reminders cannot run after the browser tab is closed.
