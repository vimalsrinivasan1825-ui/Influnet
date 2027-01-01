// Imports nothing: the website's unit tests load this file.

/** Storage answers 400 to every refusal and puts the real reason in the body. */
export function proofProblem(status: number, body: string, what = 'screenshot'): string {
  if (status === 413 || /"statusCode":\s*"413"/.test(body)) return `That ${what} is too large.`;
  if (/"statusCode":\s*"415"|mime type/i.test(body)) return 'That kind of picture does not work here. Add a JPG or PNG.';
  return `The ${what} did not upload. Please try again.`;
}
