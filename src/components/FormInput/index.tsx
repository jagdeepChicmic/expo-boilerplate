import { ComponentProps } from 'react';

import { Control, FieldValues, Path, useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import Input from '@components/Input';

type Props<T extends FieldValues> = Omit<
  ComponentProps<typeof Input>,
  'value' | 'onChangeText' | 'onBlur' | 'error'
> & {
  control: Control<T>;
  name: Path<T>;
  onChangeText?: (text: string) => void;
};

/** `Input` wired to react-hook-form; error messages are i18n keys. */
function FormInput<T extends FieldValues>({
  control,
  name,
  onChangeText,
  ...rest
}: Props<T>) {
  const { t } = useTranslation();
  const { field, fieldState } = useController({ control, name });
  const message = fieldState.error?.message;

  return (
    <Input
      {...rest}
      value={field.value ?? ''}
      onChangeText={text => {
        field.onChange(text);
        onChangeText?.(text);
      }}
      onBlur={field.onBlur}
      error={message ? t(message) : undefined}
    />
  );
}

export default FormInput;
