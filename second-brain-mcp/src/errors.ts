// Errors meant for the calling model: their message is shown as the tool result, so it says what went wrong and what to do.
export class ToolError extends Error {}

// Postgres and PostgREST failures in words a model can act on; anything unrecognised keeps its original message.
export function fromDb(error: { code?: string; message: string; details?: string | null }): ToolError {
  if (error.code === '42501') return new ToolError("Row-level security refused this: the signed-in account may not do this in this project.")
  if (error.code === '23514') return new ToolError(`A value is not allowed for its column (${error.message}). Call marketing_describe_section for the allowed values.`)
  if (error.code === '23503') return new ToolError('A linked record does not exist in this project. Use ids from marketing_list_records.')
  if (error.code === '22P02') return new ToolError(`A value has the wrong format: ${error.message}`)
  return new ToolError(error.details ? `${error.message} (${error.details})` : error.message)
}
