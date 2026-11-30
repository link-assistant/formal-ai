### Security

- Publish the Formal AI crate with crates.io OIDC trusted publishing by default
  in both release modes. Use the optional `CARGO_TOKEN` only if the exchange
  cannot provide a token.

### Fixed

- Keep the interpreter in explicit terminal commands such as
  `Run bash -n preflight-credentials.sh`.
