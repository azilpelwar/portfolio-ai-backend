# Architecture Decision Records (ADR)

This directory contains Architecture Decision Records (ADRs) for significant architectural decisions made in the Portfolio AI Backend project.

## What is an ADR?

An Architecture Decision Record (ADR) is a document that captures an important architectural decision made along with its context and consequences. It provides a historical record of why certain decisions were made and serves as documentation for future reference.

## ADR Format

Each ADR contains:
- **Status**: Proposed, Accepted, Deprecated, or Superseded
- **Context**: The issue motivating this decision
- **Decision**: The change we're proposing or have agreed to implement
- **Consequences**: The resulting context after applying the decision

## Index of ADRs

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [001](./001-plaid-integration.md) | Plaid Integration for Investment Account Connectivity | Accepted | 2025-10-26 |

## Creating a New ADR

1. Copy the template below
2. Number it sequentially (002, 003, etc.)
3. Fill in all sections
4. Update this README with the new entry

### ADR Template

```markdown
# ADR XXX: [Title]

## Status
[Proposed | Accepted | Deprecated | Superseded]

## Context
[Describe the issue or situation that necessitates a decision]

## Decision
[Describe the decision and why this approach was chosen]

## Consequences
[Describe the resulting context after applying the decision, including both positive and negative outcomes]

## Alternatives Considered
[List other options that were evaluated and why they were not chosen]

## References
[Links to relevant documentation, discussions, or resources]
```

## Guidelines

- ADRs are immutable once accepted
- To change an accepted ADR, create a new ADR that supersedes it
- Keep ADRs concise but complete
- Include enough context for future readers
- Document both technical and business reasoning
- Add diagrams when helpful

## Related Documentation

- [Technical Documentation](../) - General project documentation
- [API Documentation](../API_EXAMPLES.md) - API usage examples
- [Environment Variables](../ENVIRONMENT_VARIABLES.md) - Configuration guide

---

**Last Updated**: October 26, 2025

