/*
 * SafeChat Shield — C Censorship Engine (JSON Edition)
 *
 * Reads badwords.json using a built-in lightweight parser.
 *
 * Compile to WASM:
 * emcc censor_engine.c -O3 -s WASM=1 \
 *     -s EXPORTED_FUNCTIONS="['_init_censor','_censor_text','_get_html_len']" \
 *     -s ALLOW_MEMORY_GROWTH=1 -s NO_ENTRY=1 --no-entry \
 *     --embed-file badwords.json@/badwords.json \
 *     -o censor_engine.js
 */
#include <stdio.h>
#include <string.h>
#include <ctype.h>
#include <stdlib.h>

#define MAX_WORDS 1500
#define MAX_WORD_LEN 64

static char words[MAX_WORDS][MAX_WORD_LEN];
static int word_count = 0;
static int g_html_len = 0;

void init_censor()
{
    if (word_count > 0)
        return;

    // 1. Open the JSON file
    FILE *file = fopen("/badwords.json", "r");
    if (!file)
        return;

    // 2. Read entire JSON file into memory
    fseek(file, 0, SEEK_END);
    long fsize = ftell(file);
    fseek(file, 0, SEEK_SET);

    char *json = (char *)malloc(fsize + 1);
    fread(json, 1, fsize, file);
    json[fsize] = '\0';
    fclose(file);

    // 3. Custom lightweight JSON parser
    char *ptr = json;

    // Find every occurrence of "word": "
    while ((ptr = strstr(ptr, "\"word\"")) != NULL && word_count < MAX_WORDS)
    {

        // Skip to the colon
        ptr = strchr(ptr, ':');
        if (!ptr)
            break;
        ptr++;

        // Skip spaces and the opening quote "
        while (*ptr == ' ' || *ptr == '\"')
            ptr++;

        // Extract the actual word until the closing quote "
        int i = 0;
        while (*ptr != '\"' && *ptr != '\0' && i < MAX_WORD_LEN - 1)
        {
            words[word_count][i++] = tolower((unsigned char)*ptr);
            ptr++;
        }
        words[word_count][i] = '\0';

        // Only save if it's a valid word
        if (strlen(words[word_count]) > 1)
        {
            word_count++;
        }

        // Move past this object to find the next one
        ptr = strchr(ptr, '}');
        if (!ptr)
            break;
        ptr++;
    }

    free(json);
}

static int match_ci(const char *a, const char *b, int len)
{
    for (int i = 0; i < len; i++)
    {
        if (tolower((unsigned char)a[i]) != tolower((unsigned char)b[i]))
            return 0;
    }
    return 1;
}

// Allow letters and numbers (for leetspeak like "sh1t", "f4g")
static int is_clean_char(char c)
{
    return isalnum((unsigned char)c);
}

void censor_text(const char *input, int in_len, char *output, int out_max)
{
    g_html_len = 0;
    int out_idx = 0;

    // Create a lowercase version for matching
    char *lower_in = (char *)malloc(in_len + 1);
    for (int i = 0; i < in_len; i++)
        lower_in[i] = tolower((unsigned char)input[i]);
    lower_in[in_len] = '\0';

    int i = 0;
    while (i < in_len && out_idx < out_max - 200)
    {
        int matched = 0;

        // Skip punctuation during matching, but print it normally
        if (!is_clean_char(input[i]))
        {
            if (input[i] == '<')
                out_idx += snprintf(output + out_idx, out_max - out_idx, "&lt;");
            else if (input[i] == '>')
                out_idx += snprintf(output + out_idx, out_max - out_idx, "&gt;");
            else if (input[i] == '&')
                out_idx += snprintf(output + out_idx, out_max - out_idx, "&amp;");
            else
                output[out_idx++] = input[i];
            i++;
            continue;
        }

        // Check against parsed JSON words
        for (int w = 0; w < word_count; w++)
        {
            int w_len = strlen(words[w]);
            if (w_len > in_len - i)
                continue;

            if (match_ci(&lower_in[i], words[w], w_len))
            {
                // Strict word boundaries (so "ass" doesn't trigger "class")
                int start_ok = (i == 0 || !is_clean_char(input[i - 1]));
                int end_ok = (i + w_len == in_len || !is_clean_char(input[i + w_len]));

                if (start_ok && end_ok)
                {
                    // Write the clickable censored span
                    out_idx += snprintf(output + out_idx, out_max - out_idx,
                                        "<span class=\"scs-censored\" data-word=\"%s\">", words[w]);

                    for (int k = 0; k < w_len; k++)
                        output[out_idx++] = '*';

                    out_idx += snprintf(output + out_idx, out_max - out_idx, "</span>");

                    i += w_len;
                    matched = 1;
                    break;
                }
            }
        }

        if (!matched)
        {
            output[out_idx++] = input[i];
            i++;
        }
    }

    output[out_idx] = '\0';
    g_html_len = out_idx;
    free(lower_in);
}

int get_html_len() { return g_html_len; }