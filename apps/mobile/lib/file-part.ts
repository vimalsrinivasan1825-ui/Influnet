/**
 * A picked file as a FormData part. React Native streams `{ uri, name, type }`
 * off the disk; a browser needs the bytes (file-part.web.ts).
 */
export async function appendFile(form: FormData, field: string, file: { uri: string; name: string; type: string }): Promise<void> {
  form.append(field, file as unknown as Blob);
}
