#include "phone_history.h"

#include <fcntl.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

enum { BOLD = 1, DIM = 2, ITALIC = 4, UNDERLINE = 8, INVERSE = 16, STRIKE = 32, HIDDEN = 64, OVERLINE = 128 };
struct rendition { int flags, fg, bg; };
static const struct rendition normal = {0, -1, -1};
struct change { long offset; struct rendition style; };
struct history_styles { size_t used, capacity; struct change* changes; };

void history_styles_free(struct history_styles* s) {
  if (s) free(s->changes);
  free(s);
}

static void sgr(char* params, struct rendition* style) {
  int values[64], n = 0;
  do {
    // A colon in 4:n selects an underline variant; keep the underline itself.
    values[n++] = atoi(params);
    params = strchr(params, ';');
    if (params) params++;
  } while (params && n < 64);
  for (int i = 0; i < n; i++) {
    int c = values[i];
    if (c == 0) *style = normal;
    else if (c == 1) style->flags |= BOLD;
    else if (c == 2) style->flags |= DIM;
    else if (c == 3) style->flags |= ITALIC;
    else if (c == 4 || c == 21) style->flags |= UNDERLINE;
    else if (c == 7) style->flags |= INVERSE;
    else if (c == 8) style->flags |= HIDDEN;
    else if (c == 9) style->flags |= STRIKE;
    else if (c == 22) style->flags &= ~(BOLD | DIM);
    else if (c == 23) style->flags &= ~ITALIC;
    else if (c == 24) style->flags &= ~UNDERLINE;
    else if (c == 27) style->flags &= ~INVERSE;
    else if (c == 28) style->flags &= ~HIDDEN;
    else if (c == 29) style->flags &= ~STRIKE;
    else if (c == 53) style->flags |= OVERLINE;
    else if (c == 55) style->flags &= ~OVERLINE;
    else if (c >= 30 && c <= 37) style->fg = c - 30;
    else if (c >= 40 && c <= 47) style->bg = c - 40;
    else if (c >= 90 && c <= 97) style->fg = c - 90 + 8;
    else if (c >= 100 && c <= 107) style->bg = c - 100 + 8;
    else if (c == 39) style->fg = -1;
    else if (c == 49) style->bg = -1;
    else if ((c == 38 || c == 48 || c == 58) && i + 1 < n) {
      int mode = values[++i], color = -1;
      if (mode == 5 && i + 1 < n) color = values[++i] & 255;
      if (mode == 2 && i + 3 < n) {
        color = 0x1000000 | ((values[i + 1] & 255) << 16) | ((values[i + 2] & 255) << 8) | (values[i + 3] & 255);
        i += 3;
      }
      if (c == 38) style->fg = color;
      if (c == 48) style->bg = color;
    }
  }
}

int history_decode(FILE** file, struct history_styles** result) {
  struct history_styles* s = calloc(1, sizeof(*s));
  FILE* plain = tmpfile();
  if (!s || !plain || fcntl(fileno(plain), F_SETFD, FD_CLOEXEC) < 0 || fseek(*file, 0, SEEK_SET)) goto failed;
  long offset = 0;
  struct rendition style = normal, emitted = normal;
  int c;
  while ((c = getc(*file)) != EOF) {
    if (c == 27) {
      c = getc(*file);
      if (c == '[') {
        char params[128];
        size_t len = 0;
        while ((c = getc(*file)) != EOF && c >= 0x20 && c < 0x40) {
          if (len < sizeof(params)) params[len++] = (char)c;
        }
        if (c == 'm' && len < sizeof(params)) {
          params[len] = 0;
          sgr(params, &style);
        }
      } else if (c == ']') {
        // Discard hyperlink destinations. Only visible terminal text is copied or rendered.
        int previous = 0;
        while ((c = getc(*file)) != EOF && c != 7 && !(previous == 27 && c == '\\')) previous = c;
      }
      continue;
    }
    if (c < 32 && c != '\n' && c != '\t') continue;
    if (style.flags != emitted.flags || style.fg != emitted.fg || style.bg != emitted.bg) {
      if (s->used == s->capacity) {
        size_t capacity = s->capacity ? s->capacity * 2 : 64;
        void* changes = realloc(s->changes, capacity * sizeof(*s->changes));
        if (!changes) goto failed;
        s->changes = changes;
        s->capacity = capacity;
      }
      s->changes[s->used++] = (struct change){offset, style};
      emitted = style;
    }
    if (putc(c, plain) == EOF) goto failed;
    offset++;
  }
  if (ferror(*file) || fflush(plain)) goto failed;
  fclose(*file);
  *file = plain;
  *result = s;
  return 0;
failed:
  history_styles_free(s);
  if (plain) fclose(plain);
  return -1;
}

void history_page_styles(const struct history_styles* s, long start, const char* text, size_t size, json_object* reply) {
  if (!s || !s->used || !size) return;
  size_t lo = 0, hi = s->used;
  while (lo < hi) {
    size_t mid = lo + (hi - lo) / 2;
    if (s->changes[mid].offset <= start) lo = mid + 1;
    else hi = mid;
  }
  size_t pos = 0;
  int utf16 = 0;
  json_object* runs = json_object_new_array();
  for (size_t i = lo ? lo - 1 : 0; i < s->used && s->changes[i].offset < start + (long)size; i++) {
    const struct change* change = &s->changes[i];
    while (start + (long)pos < change->offset) {
      unsigned char byte = text[pos++];
      if ((byte & 0xc0) != 0x80) utf16 += byte >= 0xf0 ? 2 : 1;
    }
    json_object* run = json_object_new_array();
    int fields[] = {utf16, change->style.flags, change->style.fg, change->style.bg};
    for (size_t k = 0; k < 4; k++) json_object_array_add(run, json_object_new_int(fields[k]));
    json_object_array_add(runs, run);
  }
  json_object_object_add(reply, "styles", runs);
}
