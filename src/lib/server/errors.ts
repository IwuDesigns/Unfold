/** An error whose message is safe to show to the user. */
export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "UserError";
  }
}

export function toUserMessage(err: unknown): { message: string; status: number } {
  if (err instanceof UserError) return { message: err.message, status: err.status };
  console.error("[unfold]", err);
  return { message: "Something went wrong while processing the image.", status: 500 };
}
