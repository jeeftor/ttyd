#pragma once
#include <json.h>
#include <stdio.h>

struct history_styles;
// Replace tmux's styled capture with plain text and index its rendition changes.
int history_decode(FILE** file, struct history_styles** styles);
void history_styles_free(struct history_styles* styles);
void history_page_styles(const struct history_styles* styles, long start, const char* text, size_t size, json_object* reply);
