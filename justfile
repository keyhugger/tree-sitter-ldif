set positional-arguments
alias b := build
alias g := gen
alias t := test
alias c := case
alias h := highlight

default:
    just --list

# Regenerate src/parser.c and friends from grammar.js
gen:
    tree-sitter generate

# Generate the parser and build the shared library
build: gen
    tree-sitter build

# Run the corpus and highlight tests
test: gen
    tree-sitter test

# Run the tests whose name matches the argument
case arg:
    tree-sitter test --include {{arg}}

# Regenerate the expected trees of the corpus tests (review the diff!)
update-tests: gen
    tree-sitter test --update --show-fields

# Check incremental parsing against random edits of the corpus
fuzz: gen
    tree-sitter fuzz

# Run the Rust and Node.js binding tests
test-bindings: gen
    cargo test
    npm install
    npm test

debug file="examples/all-features.ldif":
    tree-sitter parse --debug-build {{file}}

parse file="examples/all-features.ldif":
    tree-sitter parse {{file}}

highlight file="examples/all-features.ldif":
    tree-sitter highlight {{file}}
