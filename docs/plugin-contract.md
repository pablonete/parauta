# Page plugin contract

This document defines the boundary for future page plugins. Plugins are selected per repository, can replace the main page content, and keep their feedback in ordinary GitHub issue comments. They do not change notebook browsing, issue history, or the reply dock.

## Selection

A repository opts in by adding one GitHub topic in the form `parauta-plugin-<id>`, where `<id>` is a lowercase kebab-case plugin identifier, such as `parauta-plugin-diagram`.

The app maps that topic to an implementation in its own, explicit plugin registry. A topic declares which bundled implementation to use; it is never a URL, package name, script, or permission to load code from the repository. If no plugin topic is present, the app uses the standard issue-page renderer. If the topic is unknown or more than one plugin topic is present, the app keeps the standard renderer and shows a configuration notice.

## Wikimedia Commons video integration

The bundled `commons` plugin is selected with the `parauta-plugin-commons` repository topic. In an issue body, a line such as `commons: ocean rescue` searches Wikimedia Commons for videos. The search term is sent to Wikimedia Commons, so use this directive only when that external request is appropriate. The plugin shows video titles and available license metadata, accepts only direct HTTPS video files hosted by Wikimedia Commons, and uses the bundled video player and timestamped reply action. Results follow Wikimedia's search rank, and drawing and numbered comments stay disabled until the search has finished. When several clips are shown, a timestamp reply starts with the clip's title. Search failures and empty results are shown in the page; no authentication or third-party script is used.

## Rendering boundary

The host passes plugins an optional `onReplyText` callback that appends text to the reply box, so a plugin can start a comment without owning posting. An optional `onBusyChange` callback lets a plugin disable marking while content that moves the page is still loading, and `isDescription` tells it when it renders the issue description. A plugin renders only the main content area of an issue page. The host supplies read-only repository, issue, and issue-comment data and owns loading, authentication, navigation, issue history, drawing tools, and reply posting. A plugin must not make authenticated GitHub requests itself or replace those host controls.

Plugins are bundled with the app and use its supported UI and rendering APIs. They must render untrusted issue and comment content as text, or through a safe Markdown renderer once the host provides one (bodies are plain text today); they must not execute content from issues, comments, or repository metadata as code or raw HTML. Rendered content must remain usable with touch, keyboard, and assistive technology.

## Feedback in issue comments

A plugin may turn its feedback into a normal issue-comment body block using a plugin-specific, versioned, human-readable Markdown format. The block starts with an opening marker such as `<!-- parauta-plugin:diagram feedback:v1 -->`, followed by the feedback in readable Markdown, and ends with the closing marker `<!-- /parauta-plugin:diagram -->`. A plugin reads only the text between its own markers and supported format versions; text outside the block and other comments remain ordinary content. The block must not nest, and each plugin writes at most one block per comment.

The reply flow joins typed text, in-place comments (`**Comment N**`) and the numbered-pin list into one body. The plugin block is one segment of that body: it may appear anywhere, but only as whole lines, and the host never edits inside it. Anything outside the markers belongs to the host or the user.

Today, bodies are shown as plain text, so markers are visible in the comment history. Once the host renders Markdown safely, it must hide plugin markers (HTML comments) while still showing the feedback text between them. Markers are for parsing and never replace the visible feedback text.

The plugin creates comment content; the host posts it through the existing reply flow, preserving normal authentication, preview, retries, and reply-back behavior. Plugins do not write to a separate store or attach files themselves. Referenced media must remain linked by URL rather than uploaded by the plugin. Images the host makes (drawings, pasted screenshots, selection screenshots) are still attached to the same reply under the host's rules.

## Embedded app plugin

The `app` plugin (`parauta-plugin-app`) turns a line holding only an `https` link (no credentials, at most three per body) into an iframe. The frame is sandboxed without `allow-same-origin`, sends no referrer, and is created only from a parsed URL, never from issue HTML. Sites that forbid framing show the browser's blocked page; the new-tab link remains. Only the host's own page content is exported, so the framed app is not captured.

## Export limitation

The host's PNG export for drawings and selection screenshots paints text, the pasted image and the frame of `video` elements that was showing when the first mark was placed (the current frame for selection screenshots) (only when the video is CORS-readable; otherwise a black box). Plugin graphics and embedded frames are not included, which affects plugins that rely on them (#61, #64).

## Compatibility

Plugin identifiers and feedback format versions are stable public data. A plugin must continue to read the versions it has already published, or leave unrecognized versions visible as ordinary comment text. Changes to a plugin's identifier or serialized format require an explicit compatibility plan.
