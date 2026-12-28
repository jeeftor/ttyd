#include "phone.h"
#include "phone_history.h"

#include <ctype.h>
#include <fcntl.h>
#include <json.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#include "server.h"
extern char** environ;
char *phone_socket = "ttyp", *phone_session = "phone";
static uv_mutex_t commands;
typedef struct history_file {
  char id[32];
  FILE* file;
  struct history_styles* styles;
  struct history_file* next;
} history_file;
typedef struct peer {
  struct pss_tty* pss;
  struct peer* next;
  bool busy, phone;
  history_file* histories;
  uint64_t seen, used;
  int cols, rows;
  char* reply;
} peer;
static peer* peers;
static unsigned pending_jobs;
typedef struct {
  uv_work_t work;
  peer* client;
  json_object* request;
  char* reply;
  int cols, rows;
} job;

#define REQUEST_CACHE_SIZE 64
#define REQUEST_CACHE_AGE_MS (15ULL * 60 * 1000)
typedef struct {
  char id[81];
  char op[16];
  uint64_t time;
  uint64_t text_hash;
} request_echo;
static request_echo request_cache[REQUEST_CACHE_SIZE];
static size_t request_cache_position;

/* Each invocation has an argv boundary and runs off the websocket event loop. */
static int run(char** args, char** output, const char* input, FILE* capture) {
  int out[2];
  FILE* source = tmpfile();
  if (!source) {
    *output = strdup("Cannot allocate command input");
    return -1;
  }
  if (input && fwrite(input, 1, strlen(input), source) != strlen(input)) {
    fclose(source);
    *output = strdup("Cannot write command input");
    return -1;
  }
  rewind(source);
  if (pipe(out)) {
    fclose(source);
    *output = strdup("Cannot allocate command output");
    return -1;
  }
  char* argv[40] = {"tmux", "-L", phone_socket, "-f", "/dev/null"};
  int n = 5;
  for (int i = 0; args[i] && n < 39; i++) argv[n++] = args[i];
  argv[n] = NULL;
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, fileno(source), 0);
  posix_spawn_file_actions_adddup2(&actions, capture ? fileno(capture) : out[1], 1);
  posix_spawn_file_actions_adddup2(&actions, out[1], 2);
  posix_spawn_file_actions_addclose(&actions, out[0]);
  posix_spawn_file_actions_addclose(&actions, out[1]);
  posix_spawn_file_actions_addclose(&actions, fileno(source));
  pid_t pid;
  int error = posix_spawnp(&pid, "tmux", &actions, NULL, argv, environ);
  posix_spawn_file_actions_destroy(&actions);
  fclose(source);
  close(out[1]);
  if (error) {
    close(out[0]);
    *output = strdup("Cannot execute tmux");
    return -1;
  }
  size_t used = 0, capacity = 1048576;
  char* buf = malloc(capacity + 1);
  struct pollfd fd = {out[0], POLLIN, 0};
  while (used < capacity) {
    if (poll(&fd, 1, 10000) <= 0) {
      kill(pid, SIGKILL);
      break;
    }
    ssize_t count = read(out[0], buf + used, capacity - used);
    if (count <= 0) break;
    used += count;
  }
  if (used == capacity) kill(pid, SIGKILL);
  close(out[0]);
  int status;
  waitpid(pid, &status, 0);
  buf[used] = 0;
  *output = buf;
  return WIFEXITED(status) ? WEXITSTATUS(status) : -1;
}
#define RUN(...) run((char*[]){__VA_ARGS__, NULL}, &out, NULL, NULL)
static int new_session(char** output) {
  // tmux fixes a pane's history limit when it creates the pane.
  return run((char*[]){"start-server", ";", "set-option", "-g", "history-limit", "5000", ";", "new-session",
                       "-d", "-s", phone_session, "-c", server->cwd ? server->cwd : ".", NULL},
             output, NULL, NULL);
}
static bool name_ok(const char* s) {
  if (!s || !*s || strlen(s) > 64) return false;
  for (; *s; s++)
    if (!isalnum((unsigned char)*s) && *s != '-' && *s != '_') return false;
  return true;
}
int phone_setup(void) {
  if (!name_ok(phone_socket) || !name_ok(phone_session) || server->url_arg) {
    fprintf(stderr, "ttyp: invalid socket/session name or unsupported --url-arg\n");
    return -1;
  }
  char* out = NULL;
  int exists = RUN("has-session", "-t", phone_session);
  free(out);
  out = NULL;
  if (exists && new_session(&out) != 0) {
    fprintf(stderr, "ttyp: %s\n", out);
    free(out);
    return -1;
  }
  free(out);
  RUN("set-option", "-t", phone_session, "status", "off");
  free(out);
  RUN("set-option", "-t", phone_session, "history-limit", "5000");
  free(out);
  RUN("set-option", "-w", "-g", "monitor-activity", "on");
  free(out);
  RUN("set-option", "-w", "-g", "monitor-bell", "on");
  free(out);
  RUN("set-option", "-w", "-t", phone_session, "window-size", "manual");
  free(out);
  RUN("set-option", "-w", "-g", "remain-on-exit", "on");
  free(out);
  for (int i = 0; i < server->argc; i++) free(server->argv[i]);
  free(server->argv);
  char* args[] = {"tmux", "-L", phone_socket, "attach-session", "-t", phone_session, NULL};
  server->argc = 6;
  server->argv = calloc(7, sizeof(char*));
  for (int i = 0; i < 6; i++) server->argv[i] = strdup(args[i]);
  uv_mutex_init(&commands);
  return 0;
}
static const char* str(json_object* o, const char* key) {
  json_object* v = NULL;
  return json_object_object_get_ex(o, key, &v) && json_object_is_type(v, json_type_string) ? json_object_get_string(v)
                                                                                           : "";
}
static int number(json_object* o, const char* key) {
  json_object* v = NULL;
  return json_object_object_get_ex(o, key, &v) ? json_object_get_int(v) : 0;
}
static bool request_id_ok(const char* id) {
  size_t length = strlen(id);
  if (length < 8 || length > 80) return false;
  for (; *id; id++)
    if (!isalnum((unsigned char)*id) && *id != '-' && *id != '_') return false;
  return true;
}
static uint64_t text_hash(const char* text) {
  uint64_t hash = 1469598103934665603ULL;
  for (const unsigned char* c = (const unsigned char*)text; *c; c++) {
    hash ^= *c;
    hash *= 1099511628211ULL;
  }
  return hash;
}
static bool repeated_request(const char* op, const char* id, const char* text) {
  if (!request_id_ok(id)) return false;
  uint64_t now = uv_hrtime() / 1000000, hash = text_hash(text);
  for (size_t i = 0; i < REQUEST_CACHE_SIZE; i++)
    if (!strcmp(request_cache[i].id, id) && !strcmp(request_cache[i].op, op) && request_cache[i].text_hash == hash &&
        now - request_cache[i].time < REQUEST_CACHE_AGE_MS)
      return true;
  return false;
}
static void remember_request(const char* op, const char* id, const char* text) {
  if (!request_id_ok(id) || strlen(op) >= sizeof(request_cache[0].op)) return;
  request_echo* item = &request_cache[request_cache_position];
  snprintf(item->id, sizeof(item->id), "%s", id);
  snprintf(item->op, sizeof(item->op), "%s", op);
  item->time = uv_hrtime() / 1000000;
  item->text_hash = text_hash(text);
  request_cache_position = (request_cache_position + 1) % REQUEST_CACHE_SIZE;
}
#define FIELD_SEPARATOR "\\037TTYP\\037"
static char* next_field(char** cursor) {
  char* start = *cursor;
  if (!start) return (char*)"";
  char* end = strstr(start, FIELD_SEPARATOR);
  if (end) {
    *end = 0;
    *cursor = end + sizeof(FIELD_SEPARATOR) - 1;
  } else {
    start[strcspn(start, "\r\n")] = 0;
    *cursor = NULL;
  }
  return start;
}
static json_object* windows(void) {
  char* out = NULL;
  json_object* list = json_object_new_array();
  if (RUN("list-windows", "-t", phone_session, "-F", "#{window_id}") == 0) {
    char* save = NULL;
    for (char* id = strtok_r(out, "\n", &save); id; id = strtok_r(NULL, "\n", &save))
      json_object_array_add(list, json_object_new_string(id));
  }
  free(out);
  return list;
}
static bool belongs(json_object* ids, const char* id) {
  for (size_t i = 0; i < json_object_array_length(ids); i++)
    if (!strcmp(id, json_object_get_string(json_object_array_get_idx(ids, i)))) return true;
  return false;
}
static void remove_history(history_file** link) {
  history_file* item = *link;
  *link = item->next;
  history_styles_free(item->styles);
  fclose(item->file);
  free(item);
}

static void close_histories(peer* p) {
  while (p->histories) remove_history(&p->histories);
}

static int history_page(peer* p, const char* id, bool earlier, bool styled, json_object* reply, char** out) {
  history_file** link = &p->histories;
  while (*link && strcmp((*link)->id, id)) link = &(*link)->next;
  if (!earlier) {
    if (*link) remove_history(link);
    history_file* item = calloc(1, sizeof(*item));
    if (!item) goto failed;
    item->file = tmpfile();
    if (!item->file) {
      free(item);
      goto failed;
    }
    snprintf(item->id, sizeof(item->id), "%s", id);
    item->next = *link;
    *link = item;
    if (fcntl(fileno(item->file), F_SETFD, FD_CLOEXEC) < 0) goto failed;
    int result = run((char*[]){"capture-pane", styled ? "-pe" : "-p", "-J", "-t", (char*)id, "-S", "-5000", NULL},
                     out, NULL, item->file);
    if (result) {
      remove_history(link);
      return result;
    }
    if (styled && history_decode(&item->file, &item->styles)) goto failed;
    if (fseek(item->file, 0, SEEK_END)) goto failed;
  }
  if (!*link) goto failed;
  FILE* file = (*link)->file;
  long end = ftell(file);
  if (end < 0) goto failed;
  char page[65536];
  size_t count = end < (long)sizeof(page) ? (size_t)end : sizeof(page);
  long start = end - (long)count;
  if (fseek(file, start, SEEK_SET) || fread(page, 1, count, file) != count) goto failed;
  size_t skip = 0;
  if (start) {
    // Prefer whole lines, but still make progress through a single very long line.
    char* newline = memchr(page, '\n', count / 2);
    if (newline) skip = (size_t)(newline - page) + 1;
    else while (skip < count && ((unsigned char)page[skip] & 0xc0) == 0x80) skip++;
  }
  long remaining = start + (long)skip;
  if (fseek(file, remaining, SEEK_SET)) goto failed;
  json_object_object_add(reply, "text", json_object_new_string_len(page + skip, (int)(count - skip)));
  json_object_object_add(reply, "earlier", json_object_new_boolean(remaining > 0));
  history_page_styles((*link)->styles, remaining, page + skip, count - skip, reply);
  if (!remaining) remove_history(link);
  return 0;

failed:
  if (*link && !strcmp((*link)->id, id)) remove_history(link);
  free(*out);
  *out = strdup("History unavailable. Tap Refresh to capture it again.");
  return -1;
}

static void execute(uv_work_t* work) {
  job* j = work->data;
  uv_mutex_lock(&commands);
  json_object *reply = json_object_new_object(), *ids = NULL;
  const char *op = str(j->request, "op"), *id = str(j->request, "id");
  char* out = NULL;
  int result = 0;
  bool duplicate = false;
  if (!strcmp(op, "ping")) {
    json_object_object_add(reply, "pong", json_object_new_boolean(true));
    json_object_object_add(reply, "version", json_object_new_string(TTYD_VERSION));
    json_object_object_add(reply, "cols", json_object_new_int(j->cols));
    json_object_object_add(reply, "rows", json_object_new_int(j->rows));
    j->reply = strdup(json_object_to_json_string(reply));
    json_object_put(reply);
    uv_mutex_unlock(&commands);
    return;
  }
  ids = windows();
  if (!strcmp(op, "create")) {
    if (json_object_array_length(ids)) {
      const char* cwd = server->cwd ? server->cwd : ".";
      char* here_path = NULL;
      if (number(j->request, "here")) {
        int path_result = RUN("display-message", "-p", "-t", phone_session, "#{pane_current_path}");
        if (!path_result) {
          out[strcspn(out, "\r\n")] = 0;
          if (*out) here_path = strdup(out);
        }
        free(out);
        out = NULL;
        if (here_path) cwd = here_path;
      }
      result = RUN("new-window", "-t", phone_session, "-c", (char*)cwd);
      free(here_path);
    } else
      result = new_session(&out);
  } else if (!strcmp(op, "discard-history")) {
    close_histories(j->client);
  } else if (strcmp(op, "state")) {
    if (!belongs(ids, id)) {
      result = -1;
      out = strdup("This terminal no longer exists");
    } else if (!strcmp(op, "select"))
      result = RUN("select-window", "-t", (char*)id);
    else if (!strcmp(op, "close"))
      result = RUN("kill-window", "-t", (char*)id);
    else if (!strcmp(op, "restart")) {
      char* active_id = NULL;
      if (run((char*[]){"display-message", "-p", "-t", phone_session, "#{window_id}", NULL}, &active_id, NULL,
              NULL) == 0)
        active_id[strcspn(active_id, "\r\n")] = 0;
      else {
        free(active_id);
        active_id = NULL;
      }
      result = RUN("respawn-window", "-t", (char*)id);
      if (!result && active_id && *active_id && strcmp(active_id, id)) {
        free(out);
        out = NULL;
        result = RUN("select-window", "-t", active_id);
      }
      free(active_id);
    } else if (!strcmp(op, "rename")) {
      const char* name = str(j->request, "name");
      if (!*name || strlen(name) > 128 || strpbrk(name, "\r\n\t")) {
        result = -1;
        out = strdup("Use a name of 1–128 bytes without tabs or newlines");
      } else
        result = RUN("rename-window", "-t", (char*)id, (char*)name);
    } else if (!strcmp(op, "earlier") || (!strcmp(op, "capture") && number(j->request, "paged"))) {
      result = history_page(j->client, id, !strcmp(op, "earlier"), number(j->request, "styled"), reply, &out);
    } else if (!strcmp(op, "capture")) {
      if (number(j->request, "visible"))
        result = RUN("capture-pane", "-p", "-J", "-t", (char*)id);
      else
        result = RUN("capture-pane", "-p", "-J", "-t", (char*)id, "-S", "-5000");
      if (!result) json_object_object_add(reply, "text", json_object_new_string(out));
    } else if (!strcmp(op, "insert") || !strcmp(op, "insert-run")) {
      const char* request_id = str(j->request, "requestId");
      if (repeated_request(op, request_id, str(j->request, "text")))
        duplicate = true;
      else {
        result = run((char*[]){"load-buffer", "-b", "ttyp-compose", "-", NULL}, &out, str(j->request, "text"), NULL);
        if (!result) {
          free(out);
          out = NULL;
          if (!strcmp(op, "insert-run"))
            result = RUN("paste-buffer", "-d", "-p", "-b", "ttyp-compose", "-t", (char*)id, ";", "send-keys",
                         "-t", (char*)id, "Enter");
          else
            result = RUN("paste-buffer", "-d", "-p", "-b", "ttyp-compose", "-t", (char*)id);
          if (!result) remember_request(op, request_id, str(j->request, "text"));
        }
      }
    } else {
      result = -1;
      out = strdup("Unknown operation");
    }
  }
  if (result) json_object_object_add(reply, "error", json_object_new_string(out ? out : "tmux operation failed"));
  if (duplicate) json_object_object_add(reply, "duplicate", json_object_new_boolean(true));
  free(out);
  if (!strcmp(op, "create") || !strcmp(op, "close")) {
    json_object_put(ids);
    ids = windows();
  }
  history_file** link = &j->client->histories;
  while (*link) {
    if (belongs(ids, (*link)->id)) link = &(*link)->next;
    else remove_history(link);
  }
  json_object* tabs = json_object_new_array();
  char cols[16], rows[16];
  snprintf(cols, sizeof(cols), "%d", j->cols);
  snprintf(rows, sizeof(rows), "%d", j->rows);
  bool status_visible = false;
  char* metadata = NULL;
  if (json_object_array_length(ids)) {
    RUN("list-windows", "-t", phone_session, "-F",
        "#{window_id}" FIELD_SEPARATOR "#{window_name}" FIELD_SEPARATOR "#{window_active}" FIELD_SEPARATOR
        "#{window_width}" FIELD_SEPARATOR "#{window_height}" FIELD_SEPARATOR "#{window-size}" FIELD_SEPARATOR
        "#{status}" FIELD_SEPARATOR "#{pane_current_command}" FIELD_SEPARATOR "#{pane_current_path}" FIELD_SEPARATOR
        "#{pane_dead}" FIELD_SEPARATOR "#{pane_dead_status}" FIELD_SEPARATOR "#{window_bell_flag}" FIELD_SEPARATOR
        "#{window_activity}" FIELD_SEPARATOR "#{window_silence_flag}");
    metadata = out;
    out = NULL;
  }
  char* metadata_cursor = metadata;
  for (size_t i = 0; i < json_object_array_length(ids); i++) {
    const char* wid = json_object_get_string(json_object_array_get_idx(ids, i));
    json_object* tab = json_object_new_object();
    json_object_object_add(tab, "id", json_object_new_string(wid));
    int active = 0, width = 0, height = 0;
    char size_mode[16] = {0}, status[16] = {0};
    char* line_end = metadata_cursor ? strchr(metadata_cursor, '\n') : NULL;
    if (line_end) *line_end = 0;
    char* cursor = metadata_cursor ? metadata_cursor : (char*)"";
    metadata_cursor = line_end ? line_end + 1 : NULL;
    const char* row_id = next_field(&cursor);
    const char* name = next_field(&cursor);
    if (strcmp(row_id, wid)) {
      name = "";
      cursor = (char*)"";
    }
    json_object_object_add(tab, "name", json_object_new_string(name));
    active = atoi(next_field(&cursor));
    width = atoi(next_field(&cursor));
    height = atoi(next_field(&cursor));
    snprintf(size_mode, sizeof(size_mode), "%s", next_field(&cursor));
    snprintf(status, sizeof(status), "%s", next_field(&cursor));
    const char* command = next_field(&cursor);
    const char* path = next_field(&cursor);
    int dead = atoi(next_field(&cursor));
    const char* dead_status_text = next_field(&cursor);
    int dead_status = *dead_status_text ? atoi(dead_status_text) : -1;
    int bell = atoi(next_field(&cursor));
    int64_t activity_time = atoll(next_field(&cursor));
    int silence = atoi(next_field(&cursor));
    json_object_object_add(tab, "active", json_object_new_boolean(active));
    json_object_object_add(tab, "command", json_object_new_string(command));
    json_object_object_add(tab, "path", json_object_new_string(path));
    json_object_object_add(tab, "dead", json_object_new_boolean(dead));
    json_object_object_add(tab, "deadStatus", json_object_new_int(dead_status));
    json_object_object_add(tab, "bell", json_object_new_boolean(bell));
    json_object_object_add(tab, "activityAt", json_object_new_int64(activity_time));
    json_object_object_add(tab, "silence", json_object_new_boolean(silence));
    status_visible |= status[0] && strcmp(status, "off");
    // tmux redraws the client even when resize-window requests the current size.
    if (width != j->cols || height != j->rows || strcmp(size_mode, "manual")) {
      RUN("resize-window", "-t", (char*)wid, "-x", cols, "-y", rows);
      free(out);
    }
    json_object_array_add(tabs, tab);
  }
  free(metadata);
  if (status_visible) {
    RUN("set-option", "-t", phone_session, "status", "off");
    free(out);
  }
  json_object_put(ids);
  json_object_object_add(reply, "tabs", tabs);
  json_object_object_add(reply, "version", json_object_new_string(TTYD_VERSION));
  json_object_object_add(reply, "cols", json_object_new_int(j->cols));
  json_object_object_add(reply, "rows", json_object_new_int(j->rows));
  j->reply = strdup(json_object_to_json_string(reply));
  json_object_put(reply);
  uv_mutex_unlock(&commands);
}
static void finished(uv_work_t* work, int status) {
  job* j = work->data;
  peer* p = j->client;
  p->busy = false;
  pending_jobs--;
  if (p->pss) {
    free(p->reply);
    p->reply = j->reply;
    lws_callback_on_writable(p->pss->wsi);
  } else {
    free(j->reply);
    close_histories(p);
    free(p);
  }
  json_object_put(j->request);
  free(j);
}
void phone_open(struct pss_tty* pss) {
  peer* p = calloc(1, sizeof(peer));
  p->pss = pss;
  p->next = peers;
  peers = p;
  p->cols = 80;
  p->rows = 24;
  pss->phone = p;
}
void phone_close(struct pss_tty* pss) {
  peer* p = pss->phone;
  if (!p) return;
  peer** link = &peers;
  while (*link && *link != p) link = &(*link)->next;
  if (*link) *link = p->next;
  p->pss = NULL;
  free(p->reply);
  p->reply = NULL;
  if (!p->busy) {
    close_histories(p);
    free(p);
  }
  pss->phone = NULL;
}
void phone_request(struct pss_tty* pss, const char* data, size_t len) {
  peer* p = pss->phone;
  if (p->busy || p->reply) return;
  json_tokener* tok = json_tokener_new();
  json_object* req = json_tokener_parse_ex(tok, data, len);
  json_tokener_free(tok);
  if (!req || !json_object_is_type(req, json_type_object)) {
    if (req) json_object_put(req);
    return;
  }
  p->seen = uv_hrtime() / 1000000;
  if (!p->used || number(req, "activity")) p->used = p->seen;
  p->phone = number(req, "phone") != 0;
  int cols = number(req, "cols"), rows = number(req, "rows");
  if (cols >= 2 && cols <= 500) p->cols = cols;
  if (rows >= 2 && rows <= 300) p->rows = rows;
  peer* owner = p;
  for (peer* other = peers; other; other = other->next)
    if (p->seen - other->seen < 45000 &&
        ((other->phone && !owner->phone) || (other->phone == owner->phone && other->used > owner->used)))
      owner = other;
  job* j = calloc(1, sizeof(job));
  j->work.data = j;
  j->client = p;
  j->request = req;
  j->cols = owner->cols;
  j->rows = owner->rows;
  p->busy = true;
  pending_jobs++;
  if (uv_queue_work(server->loop, &j->work, execute, finished)) {
    pending_jobs--;
    p->busy = false;
    json_object_put(req);
    free(j);
  }
}
int phone_write(struct pss_tty* pss) {
  peer* p = pss->phone;
  if (!p->reply) return 0;
  size_t n = strlen(p->reply);
  unsigned char* buf = malloc(LWS_PRE + n);
  memcpy(buf + LWS_PRE, p->reply, n);
  int result = lws_write(pss->wsi, buf + LWS_PRE, n, LWS_WRITE_TEXT);
  free(buf);
  free(p->reply);
  p->reply = NULL;
  return result < 0 ? -1 : 0;
}

void phone_shutdown(void) {
  /* Closed websocket peers remain alive until their pending command finishes. */
  while (pending_jobs) {
    uv_run(server->loop, UV_RUN_NOWAIT);
    uv_sleep(1);
  }
  uv_mutex_destroy(&commands);
}
