import { FlashList, FlashListProps } from '@shopify/flash-list';

/**
 * Thin wrapper around FlashList so list defaults live in one place.
 * Use it instead of FlatList for long lists.
 */
function AppList<T>(props: FlashListProps<T>) {
  return <FlashList keyboardShouldPersistTaps="handled" {...props} />;
}

export default AppList;
