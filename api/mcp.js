// Vercel Function behind /mcp: serves the second-brain MCP bundle, which `npm run build:mcp` writes during Vercel's install step.
export { default } from '../second-brain-mcp/dist/vercel.mjs'
