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
 *   CONTINUATION a line break where no line may end (inside an OpenLDAP
 *                `.schema` definition) that is followed by an indented line
 *                or a comment line. It is an extra, so it acts as whitespace.
 *
 * State: whether the last external token was a CONTINUATION (or a comment
 * that followed one). A comment inside a multi-line `.schema` definition ends
 * at its line break: the indented line after it continues the definition, it
 * is not a folded comment line.
 */

#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdlib.h>

enum TokenType {
  EOL,
  BLANK_LINE,
  COMMENT,
  CONTINUATION,
  ERROR_SENTINEL,
};

typedef struct {
  bool in_continued_line;
} Scanner;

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
 * break of the last line, or at the end of the input. If `allow_folding` is
 * set, lines starting with a space continue the comment (RFC 2849).
 */
static bool scan_comment(TSLexer *lexer, bool allow_folding) {
  for (;;) {
    while (!lexer->eof(lexer) && !is_line_break(lexer->lookahead)) {
      advance(lexer);
    }
    lexer->mark_end(lexer);
    if (lexer->eof(lexer)) break;
    if (!consume_line_break(lexer)) break;
    lexer->mark_end(lexer);
    // A line starting with a single space continues the comment.
    if (!allow_folding || lexer->lookahead != ' ') break;
  }
  lexer->result_symbol = COMMENT;
  return true;
}

void *tree_sitter_ldif_external_scanner_create(void) {
  return calloc(1, sizeof(Scanner));
}

void tree_sitter_ldif_external_scanner_destroy(void *payload) { free(payload); }

unsigned tree_sitter_ldif_external_scanner_serialize(void *payload, char *buffer) {
  Scanner *scanner = (Scanner *)payload;
  buffer[0] = (char)scanner->in_continued_line;
  return 1;
}

void tree_sitter_ldif_external_scanner_deserialize(void *payload, const char *buffer,
                                                   unsigned length) {
  Scanner *scanner = (Scanner *)payload;
  scanner->in_continued_line = length > 0 && buffer[0];
}

bool tree_sitter_ldif_external_scanner_scan(void *payload, TSLexer *lexer,
                                            const bool *valid_symbols) {
  Scanner *scanner = (Scanner *)payload;

  // During error recovery every symbol is marked valid. Never produce the
  // zero-width end-of-file EOL in that case, so the parser cannot loop.
  bool in_error_recovery = valid_symbols[ERROR_SENTINEL];

  // Tokens that only exist at the very beginning of a line. get_column() is
  // slow (it rescans the line), so only ask for it when such a token can
  // start here.
  int32_t c = lexer->lookahead;
  bool may_start_line_token =
      (valid_symbols[COMMENT] && c == '#') ||
      (valid_symbols[BLANK_LINE] && (c == '\n' || c == '\r' || is_blank(c)));
  if (may_start_line_token && lexer->get_column(lexer) == 0) {
    if (valid_symbols[COMMENT] && lexer->lookahead == '#') {
      // The state is kept: a comment inside a definition does not end it.
      return scan_comment(lexer, !scanner->in_continued_line);
    }

    if (valid_symbols[BLANK_LINE]) {
      while (is_blank(lexer->lookahead)) advance(lexer);
      if (consume_line_break(lexer)) {
        lexer->mark_end(lexer);
        lexer->result_symbol = BLANK_LINE;
        scanner->in_continued_line = false;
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
      scanner->in_continued_line = false;
      return true;
    }

    if (!consume_line_break(lexer)) return false;
    lexer->mark_end(lexer);

    // A line break followed by a single space is a folded line, not the end
    // of the logical line. Let the internal lexer treat it as whitespace.
    if (lexer->lookahead == ' ') return false;

    lexer->result_symbol = EOL;
    scanner->in_continued_line = false;
    return true;
  }

  // No line can end here, so we are in the middle of a construct that may
  // span lines, such as a `.schema` definition:
  //
  //   attributetype ( 1.2.3 NAME 'example'
  //   \tDESC 'indented continuation line'
  //   #\tSYNTAX 1.2.3  <- a commented out line
  //   \tSYNTAX 1.3.6.1.4.1.1466.115.121.1.15 )
  if (valid_symbols[CONTINUATION] && !in_error_recovery) {
    while (is_blank(lexer->lookahead)) skip(lexer);
    if (!consume_line_break(lexer)) return false;
    if (lexer->lookahead == ' ' || lexer->lookahead == '\t' ||
        lexer->lookahead == '#') {
      lexer->mark_end(lexer);
      lexer->result_symbol = CONTINUATION;
      scanner->in_continued_line = true;
      return true;
    }
  }

  return false;
}
