# Bridge Endpoints Wave 2 Split Plan

## Problem
Currently, `bridge-endpoints.ts` in `apps/sage-shell/src/host/` holds monolithic endpoint definitions and routing logic for various Sage services, creating a bottleneck and complicating access control.

## Decision
Split `bridge-endpoints.ts` into smaller, domain-specific modules as part of the Wave 2 desktop audit and hardening plan.
- The split will separate core bridge routing, MCP governance, session management, and external credential handling.
- This maintains existing functionality while improving maintainability and compliance with isolation rules.

## Alternatives considered
- Keep monolithic file: Rejects, as it violates architecture boundaries and complicates the upcoming Wave H2 audit closures.
- Completely rewrite bridge surface: Rejects, as it disrupts stable production endpoints and requires massive regression.

## Consequences
- Improved modularity of host/bridge logic.
- Easier enforcement of specific endpoints allowlists.
- No impact on existing public endpoint contracts.
