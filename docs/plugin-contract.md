# Page plugin contract

This document defines the boundary for future page plugins. Plugins are selected per repository, can replace the main page content, and keep their feedback in ordinary GitHub issue comments. They do not change notebook browsing, issue history, or the reply dock.

## Selection

A repository opts in by adding one GitHub topic in the form `parauta-plugin-<id>`, where `<id>` is a lowercase kebab-case plugin identifier, such as `parauta-plugin-diagram`.

The app maps that topic to an implementation in its own, explicit plugin registry. A topic declares which bundled implementation to use; it is never a URL, package name, script, or permission to load code from the repository. If no plugin topic is present, the app uses the standard issue-page renderer. If the topic is unknown or more than one plugin topic is present, the app keeps the standard renderer and shows a configuration notice.

## Rendering boundary

A plugin renders only the main content area of an issue page. The host supplies read-only repository, issue, and issue-comment data and owns loading, authentication, navigation, issue history, drawing tools, and reply posting. A plugin must not make authenticated GitHub requests itself or replace those host controls.

Plugins are bundled with the app and use its supported UI and rendering APIs. They must render untrusted issue and comment content as text, or through a safe Markdown renderer once the host provides one (bodies are plain text today); they must not execute content from issues, comments, or repository metadata as code or raw HTML. Rendered content must remain usable with touch, keyboard, and assistive technology.

The built-in diagram plugin recognizes fenced `mermaid` flowcharts using `flowchart` or `graph`, the `TB`/`TD`/`BT`/`LR`/`RL` directions, basic rectangle/rounded/decision nodes, and `-->`, `-.->`, and `==>` links with optional pipe-delimited labels. Unsupported syntax remains visible as source text; diagrams are limited to 40 nodes and 80 links. The plugin renders only when the repository has exactly the `parauta-plugin-diagram` topic. Diagram labels remain selectable for in-place text comments. The host's current PNG export does not include diagram shapes or links.

## Feedback in issue comments

A plugin may turn its feedback into a normal issue-comment body block using a plugin-specific, versioned, human-readable Markdown format. The block starts with an opening marker such as `<!-- parauta-plugin:diagram feedback:v1 -->`, followed by the feedback in readable Markdown, and ends with the closing marker `<!-- /parauta-plugin:diagram -->`. A plugin reads only the text between its own markers and supported format versions; text outside the block and other comments remain ordinary content. The block must not nest, and each plugin writes at most one block per comment.

The reply flow joins typed text, in-place comments (`**Comment N**`) and the numbered-pin list into one body. The plugin block is one segment of that body: it may appear anywhere, but only as whole lines, and the host never edits inside it. Anything outside the markers belongs to the host or the user.

Today, bodies are shown as plain text, so markers are visible in the comment history. Once the host renders Markdown safely, it must hide plugin markers (HTML comments) while still showing the feedback text between them. Markers are for parsing and never replace the visible feedback text.

The plugin creates comment content; the host posts it through the existing reply flow, preserving normal authentication, preview, retries, and reply-back behavior. Plugins do not write to a separate store or attach files themselves. Referenced media must remain linked by URL rather than uploaded by the plugin. Images the host makes (drawings, pasted screenshots, selection screenshots) are still attached to the same reply under the host's rules.

## Export limitation

The host's PNG export for drawings and selection screenshots paints only text and the pasted image. Plugin graphics, embedded frames and video are not included, which affects plugins that rely on them (#61, #64).

## Compatibility

Plugin identifiers and feedback format versions are stable public data. A plugin must continue to read the versions it has already published, or leave unrecognized versions visible as ordinary comment text. Changes to a plugin's identifier or serialized format require an explicit compatibility plan.
