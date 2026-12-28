# ttyp phone workspace

`ttyp` provides a personal, phone-first browser terminal backed by a dedicated
tmux workspace. Open the same URL on your phone and desktop to mirror the active
tab. Each tab is a tmux window; new tabs open a shell. Your CLI applications,
including Devin CLI, run on the server.

## Build and run

Use the repository's existing native ttyd build dependencies, Node for building
the embedded frontend, Yarn 3.6.3, and tmux on your host. Node is not needed at
runtime. The Linux CI candidates are dynamically linked Ubuntu 24.04 binaries;
install libwebsockets (including its libuv event-loop plugin), libuv, json-c,
OpenSSL, and zlib on a compatible host. They are not static portable binaries.

```sh
cd html
corepack yarn install --immutable
TTYP=1 corepack yarn build
cd ..
cmake -S . -B build-phone -DBUILD_TTYP=ON
cmake --build build-phone --parallel 4
./build-phone/ttyp -i 127.0.0.1 -p 7682 -w /your/projects
```

Run as your normal account; `--uid` and `--gid` are unsupported. The binary uses tmux socket `ttyp` and session `phone`;
you can override these with `--tmux-socket NAME --tmux-session NAME` using letters,
numbers, hyphens, and underscores. Reserve this socket for ttyp. Its tmux server
starts without your personal tmux configuration. Your normal shell configuration
still applies. Use a distinct socket for each independent deployment.

The existing ttyd transport flags for authentication, TLS, interface, base path,
and port are available. Writing and origin checks are enabled by default.
`--url-arg` and supplying an arbitrary startup command are unsupported.

For `ttyp.vookie.net`, configure your existing HTTPS/access gateway to proxy both
HTTP and WebSocket upgrades to this service, preserving the public Host header.
Protect the entire site, including `/token` and `/ws`. Keep the backend private;
this application exposes your account's shell and does not implement separate
user accounts. If your proxy runs on a different host, bind to an appropriate
private interface and restrict access to that proxy. No DNS or live gateway
changes are performed by building ttyp.

## Using your phone

While signed in to ttyp in Safari, use **Share → Add to Home Screen** and check
the icon preview. The page includes standalone-app metadata and links to the
180×180 iPhone artwork using a URL versioned by the image contents. If an
existing clip still shows an old icon, add the new clip and verify it before
removing the old one.

- The compact tab strip leaves more room for terminal output. Use the bottom
  toolbar for Keyboard, Compose, Read / copy, and Keys. Tap
  Keyboard to bring up your keyboard. Tap Keys to show or hide a tray with
  Esc, Tab, Shift+Tab, Ctrl+C, arrows, and Enter. The tray stays open between
  presses, works with your keyboard up or down, and leaves the terminal grid
  the same size. Tap More keys for other Ctrl combinations and navigation.
  With the phone keyboard open, the tab strip tucks away and the toolbar shows
  **Hide keyboard**, **Compose**, and **Keys**. Close the keyboard to restore the full controls.
- Tap Ctrl and type one letter to send a Ctrl shortcut. Tap Ctrl again to
  cancel. Ctrl+C and Ctrl+R are always available as their own keys; Ctrl+R opens
  reverse history in a shell or Devin CLI's fuzzy prompt-history picker. Hold ↑
  or ↓ to repeat.
- Compose opens a small editor over the terminal for paste and iPhone dictation.
  Tap **Expand** for a longer draft or **Collapse** to see more of the terminal.
  Changing the editor's height leaves the shared terminal grid alone.
  **Insert** pastes the draft so you can review or edit it in the terminal.
  **Insert & Run** pastes the draft and sends Enter after the paste. Both
  actions use the tab named above the draft, even after you switch tabs.
  The buttons wait for acknowledgment and preserve the draft on failure.
  **Hide draft** saves your draft for when you reopen Compose in that tab.
  Successful composer submissions are added to **History** in the composer. The
  picker reinserts a previous submission into the draft for review; it never
  executes it directly. **Clear history** affects only this browser session.
  The terminal application controls bracketed-paste behavior and how Enter is handled.
- Composer inserts carry a request ID so retrying the same draft after a dropped
  connection cannot paste it twice. Drafts, composer history, reading places,
  and acknowledged tab activity are kept in `sessionStorage`. They survive a
  page reload in the same browser tab, but not a new browser tab or a fully
  cleared browser session. A dropped terminal connection shows a reconnect message until
  terminal output resumes. Returning to the app or getting back online checks the
  connection. Input typed while disconnected is never queued or replayed. If the
  gateway session expires, tap **Sign in again**, then return to the original
  terminal to reconnect with your draft still open.
- Swipe down on the live terminal to open history near the latest output.
  Swipe up or down to read, and tap **Jump to live** to return to the terminal.
  **Read / copy** resumes the tab’s snapshot at the line you left. Swiping down
  captures fresh output. Reloading restores the saved snapshot and reading
  position when it fits within session storage; because continued paging depends
  on the backend connection, tap **Refresh** before loading still-earlier pages.
  Each snapshot includes the current pane and up to 5,000 available tmux
  scrollback lines. New panes start with a 5,000-line history limit. Existing
  panes retain the limit they were created with. Tap **Refresh** to update the
  snapshot. For long captures the reader opens the newest portion first.
  Scroll to the top and tap **Load earlier** to prepend more of that same snapshot
  while keeping your place. **Copy loaded** copies the visible and scrollable text
  you have loaded. It becomes **Copy all** when the entire snapshot is available.
  Pinching in history keeps your place. **Follow** refreshes the capture
  periodically and keeps the reader at the newest output while it is enabled.
  Use the application's navigation keys for history that it keeps inside its own
  interface. On a desktop browser, wheeling up over the terminal opens the same
  reader, and wheeling while it is open scrolls it. Wheel events are left alone
  when a terminal application enables mouse reporting.
- In the reader, tap the magnifier to **Find in history**. Type text and use
  the arrows to move between matches. Search ignores case and treats punctuation
  literally. If there is no match in loaded text, tap **Search earlier** to load
  older pages until a match appears or you reach the beginning.
- The key tray includes configurable **Snippets** for repeated agent replies and
  commands. Run snippets send text plus Enter, type snippets send text only, and
  draft snippets insert text at the composer cursor. Use **Edit snippets** for a
  compact JSON editor (up to 16 snippets); your browser remembers them. Enable
  **Pin snippets** in the ⋯ menu to expand them automatically with the key tray.
- The ⋯ menu shows the terminal dimensions, current command/path, and the
  connected server’s version, including its build commit when available. You can
  rename or close the selected tab, copy the visible screen, or open a new tab in
  the active pane's current directory. Long-press a tab for the same menu, and
  swipe horizontally from either screen edge to move between adjacent tabs.
  Inactive tabs show a yellow activity dot, a red bell dot, or a gray dot when
  their process exits. Bell and exit transitions also produce a short sound when
  the page is in the foreground and the browser permits audio. When a background
  tab exits, a nonblocking popup names it and offers **View**, **Restart**, and
  **Close** actions without leaving the current terminal. Selecting an exited
  tab shows its exit status when tmux reports it, plus **Restart** and
  **Close tab** actions. Restarting preserves the tab and starts a fresh shell
  there; closing discards the dead pane and its scrollback. Turn on
  **Compact controls** there to use smaller tabs, toolbar buttons, and shortcut
  keys. Under **Text size**, tap **−** or **+**, or choose a size directly.
  **Fit 80 columns** chooses the largest available text size that fits at least
  80 columns at the current width, or 6 px if none fits.
  Pinching the live terminal also adjusts its text size and refits the grid.
  The reader automatically fits the widest loaded line to its available width.
  Desktop browsers use a wide reader and keep text at least 12 px; phones may
  fit down to 6 px. Longer lines wrap at the minimum size. Captures preserve tmux
  foreground and background colors and common text attributes. Copy and search
  use the visible plain text. Pinch in **Read / copy** to set a
  separate reading size and keep your place. Tap **Fit width** to return to automatic sizing. **Jump to live** returns to your
  original terminal size and grid. Your browser remembers the reader size and
  separate live text sizes for portrait and landscape on your phone. Each size
  is adjustable from 6 to 20 px in 2 px steps. Closing a tab terminates its
  applications. Closing the browser only detaches.
- Choose **Focus mode** in the ⋯ menu to hide the controls. Tap the terminal to
  type, swipe down for history, or tap **⋯** at the top right to restore the
  controls. Rotation keeps Focus mode active. Reloading restores the normal layout.
  **Focus in landscape** enters Focus mode automatically when a phone rotates to
  landscape and leaves it when rotating back; manually restoring controls while
  in landscape suppresses the automatic transition until the next rotation.
- The renderer menu can use xterm's DOM, Canvas, or WebGL renderer. DOM remains
  the default and most compatible choice; accelerated rendering can be smoother
  on some phones. **Keep screen awake** uses the browser Screen Wake Lock API
  when available and is disabled on browsers without support.
- A connected phone controls terminal dimensions. Desktop browsers mirror that
  grid. Phone connections stop holding sizing after their heartbeat expires.
  Without a phone, desktop clients provide dimensions. Heartbeats with the
  same dimensions leave the terminal alone.

A server restart preserves the tmux workspace. A host reboot or tmux server exit
does not preserve running processes. For systemd, keep tmux outside the service's
termination group (for example, `KillMode=process`) if service restarts must leave
applications alive. Use an explicit tmux command to stop the workspace when
intended: `tmux -L ttyp kill-session -t phone`.

## Verification and acceptance

`test/phone-check.js` exercises the actual binary and an isolated tmux server.
`test/phone-browser.js` tests Chromium or WebKit with a simulated phone viewport.
Install Playwright and ws in a disposable prefix and set `NODE_PATH` to its
`node_modules`; set `TTYP_BINARY` to override `./build-phone/ttyp`. Set
`CHROME_HEADLESS_SHELL` to an existing headless-shell binary when needed.

Before treating a deployment as accepted, test on your actual iPhone and record
iPhone model, iOS version, and `devin --version`. Verify typing/deletion,
dictation, multiline paste, approval dialogs, cancellation, scroll/copy, keyboard
dismissal, rotation, screen lock/unlock, Wi-Fi interruptions, and desktop
mirroring. Browser emulation does not prove the on-screen keyboard behavior.
