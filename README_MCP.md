# Payload MCP Setup

This backend exposes the official Payload MCP route at `https://admin.cthousegop.com/api/mcp` when `PAYLOAD_ENABLE_MCP=true`.

## Standard setup

- Enable MCP in the live backend with `PAYLOAD_ENABLE_MCP=true`
- Use the official `/api/mcp` endpoint for routine Codex and backend work
- Authenticate with a bearer token from the `payload-mcp-api-keys` collection

Example client config:

```bash
codex mcp add payload --url https://admin.cthousegop.com/api/mcp --bearer-token-env-var PAYLOAD_MCP_TOKEN
```

`PAYLOAD_MCP_TOKEN` is the local/client env name that holds the bearer token value.
If you still have older setup scripts, `PAYLOAD_MCP_API_KEY` is accepted by the backend proxy routes as a fallback.

## Optional compatibility routes

- `https://admin.cthousegop.com/api/chatgpt-mcp` is the OAuth-backed ChatGPT connector route. Set `CHATGPT_PAYLOAD_MCP_API_KEY` to a valid Payload MCP API key so it can proxy to `/api/mcp`.
- `https://admin.cthousegop.com/api/mcp-public/<secret>` is the secret-path proxy for connector testing

## Notes

- Prefer the live `/api/mcp` endpoint whenever possible
- Keep MCP secrets in environment variables only
- The proxy route is for compatibility, not the primary backend path

## Upload an image from Omarchy

The direct `/api/mcp` endpoint supports `uploadMediaAsset`. In Payload admin, open the WebsiteGov **Payload MCP API Key** used by Codex and enable **Upload Media Asset** under **Tools**. Leave it disabled on keys that don't need it. The key's user must belong to the destination tenant or be a super admin. This tool is intentionally not added to the ChatGPT OAuth proxy, which forwards requests using a shared service key rather than the signed-in user's individual tenant permissions.

With the authorized `PAYLOAD_MCP_TOKEN` already in the shell, run:

```bash
node scripts/upload-mcp-image.mjs TENANT_ID ./image.png "Describe the image"
```

The helper sends the file bytes directly to WebsiteGov; no copying base64 into chat and no server-side file paths. It returns the Media record ID, original image URL, and social-preview URL when generated. Supported still formats are PNG, JPEG, and WebP, up to 3 MiB and 16 megapixels. The server checks the file type and removes embedded metadata. An upload does not edit or publish a post, but the uploaded image may be reachable by its media URL. To use it for a link preview, set the returned ID in **SEO → Social image** on the draft.
