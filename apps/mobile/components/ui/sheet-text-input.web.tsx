/** The browser scrolls to the field being typed in by itself, so a sheet needs nothing extra here. */
import type { Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

export function SheetTextInput(props: TextInputProps & { ref?: Ref<TextInput | null> }) {
  return <TextInput {...props} />;
}
