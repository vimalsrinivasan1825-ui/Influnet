/** The browser's half of file-part.ts. The picker hands over a blob: or data: address. */
export async function appendFile(form: FormData, field: string, file: { uri: string; name: string; type: string }): Promise<void> {
  const bytes = await (await fetch(file.uri)).blob();
  form.append(field, new File([bytes], file.name, { type: file.type || bytes.type }));
}
