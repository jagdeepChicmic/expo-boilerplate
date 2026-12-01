import { StyleSheet } from 'react-native';

import { ThemeColors } from '@theme/constants';

const styles = (Colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 100,
      paddingBottom: 8,
      paddingHorizontal: 16,
      backgroundColor: Colors.error as string,
      alignItems: 'center',
    },
    text: {
      color: '#fff',
      fontSize: 13,
    },
  });

export default styles;
