/*
 * External scanner for tree-sitter-ldif.
 *
 * LDIF is line oriented. The scanner produces the tokens that depend on line
 * structure and cannot be expressed with regular expressions alone:
 *
 *   EOL          the end of a logical line: a line break that is not followed
 *                by a space (a space would make the next line a continuation,
 *                RFC 2849 note 2), or the end of the input.
 *   BLANK_LINE   an empty or whitespace-only line. Blank lines separate
 *                records.
 *   COMMENT      a line that starts with `#` in column 0, together with its
 *                folded continuation lines and its line break.
 *
 * The scanner keeps no state, so serialization is a no-op.
 */

#include "tree_sitter/parser.h"

#include <stdbool.h>

enum TokenType {
  EOL,
  BLANK_LINE,
  COMMENT,
  ERROR_SENTINEL,
};

static inline void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static inline void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

static inline bool is_line_break(int32_t c) { return c == '\n' || c == '\r'; }

static inline bool is_blank(int32_t c) { return c == ' ' || c == '\t'; }

/*
 * Consume a `\n` or `\r\n` line break. Returns false (without consuming
 * anything meaningful) if the lexer is not on a line break.
 */
static bool consume_line_break(TSLexer *lexer) {
  if (lexer->lookahead == '\r') {
    advance(lexer);
    if (lexer->lookahead != '\n') return false;
  }
  if (lexer->lookahead != '\n') return false;
  advance(lexer);
  return true;
}

/*
 * Scan a comment line, starting at the `#`. The token ends after the line
 * break of the last (possibly folded) line, or at the end of the input.
 */
static bool scan_comment(TSLexer *lexer) {
  for (;;) {
    while (!lexer->eof(lexer) && !is_line_break(lexer->lookahead)) {
      advance(lexer);
    }
    lexer->mark_end(lexer);
    if (lexer->eof(lexer)) break;
    if (!consume_line_break(lexer)) break;
    lexer->mark_end(lexer);
    // A line starting with a single space continues the comment.
    if (lexer->lookahead != ' ') break;
  }
  lexer->result_symbol = COMMENT;
  return true;
}

void *tree_sitter_ldif_external_scanner_create(void) { return NULL; }

void tree_sitter_ldif_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_ldif_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_ldif_external_scanner_deserialize(void *payload, const char *buffer,
                                                   unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_ldif_external_scanner_scan(void *payload, TSLexer *lexer,
                                            const bool *valid_symbols) {
  (void)payload;

  // During error recovery every symbol is marked valid. Never produce the
  // zero-width end-of-file EOL in that case, so the parser cannot loop.
  bool in_error_recovery = valid_symbols[ERROR_SENTINEL];

  // Tokens that only exist at the very beginning of a line.
  if (lexer->get_column(lexer) == 0) {
    if (valid_symbols[COMMENT] && lexer->lookahead == '#') {
      return scan_comment(lexer);
    }

    if (valid_symbols[BLANK_LINE]) {
      while (is_blank(lexer->lookahead)) advance(lexer);
      if (consume_line_break(lexer)) {
        lexer->mark_end(lexer);
        lexer->result_symbol = BLANK_LINE;
        return true;
      }
      return false;
    }
  }

  if (valid_symbols[EOL]) {
    while (is_blank(lexer->lookahead)) skip(lexer);

    if (lexer->eof(lexer)) {
      if (in_error_recovery) return false;
      lexer->mark_end(lexer);
      lexer->result_symbol = EOL;
      return true;
    }

    if (!consume_line_break(lexer)) return false;
    lexer->mark_end(lexer);

    // A line break followed by a single space is a folded line, not the end
    // of the logical line. Let the internal lexer treat it as whitespace.
    if (lexer->lookahead == ' ') return false;

    lexer->result_symbol = EOL;
    return true;
  }

  return false;
}
