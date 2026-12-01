//! How a failed command reads on the terminal (issue #1668).
//!
//! `main` returning `Box<dyn Error>` prints the error's `Debug` form, which
//! quotes a string error and escapes its newlines. An agentic client then shows
//! `Error: "The complete context could not be uploaded as a gist: To get started
//! with GitHub CLI, please run:  gh auth login\nAlternatively, …"` to the user
//! (codex, issue #1668). [`CliError`] prints the message itself, so the same
//! failure reads as two plain lines.

use std::error::Error;
use std::fmt;

/// Any command failure, printed as its message rather than its `Debug` form.
///
/// It deliberately does not implement [`Error`], so every error `?` meets in
/// `main` converts into it.
pub(crate) struct CliError(Box<dyn Error>);

impl<E: Into<Box<dyn Error>>> From<E> for CliError {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

impl fmt::Debug for CliError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(&self.0, formatter)
    }
}
