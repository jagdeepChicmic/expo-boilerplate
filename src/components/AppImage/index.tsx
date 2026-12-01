import { Image, ImageProps } from 'expo-image';

/** expo-image with sensible defaults: disk+memory cache and a fade-in. */
const AppImage = ({
  transition = 200,
  cachePolicy = 'memory-disk',
  contentFit = 'cover',
  ...props
}: ImageProps) => (
  <Image
    transition={transition}
    cachePolicy={cachePolicy}
    contentFit={contentFit}
    {...props}
  />
);

export default AppImage;
