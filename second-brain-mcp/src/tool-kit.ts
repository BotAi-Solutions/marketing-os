// Shared pieces for registering tools: text results, the error wrapper, and the annotations read-only tools carry.
import { ToolError } from './errors.ts'

export type Result = { content: { type: 'text'; text: string }[]; isError?: boolean }

export const text = (body: string): Result => ({ content: [{ type: 'text', text: body }] })

export const READ = { readOnlyHint: true, openWorldHint: false } as const

// Runs a tool body and returns expected failures as an error result the model can read and act on.
export async function run(body: () => Promise<string>): Promise<Result> {
  try {
    return text(await body())
  } catch (error) {
    const message = error instanceof ToolError ? error.message : `Unexpected error: ${(error as Error).message}`
    if (!(error instanceof ToolError)) console.error(error)
    return { ...text(message), isError: true }
  }
}
