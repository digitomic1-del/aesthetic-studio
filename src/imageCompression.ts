import * as ImageManipulator from 'expo-image-manipulator';

export async function compressImageToTargetSize(uri: string, maxDimension = 1080, quality = 0.7): Promise<string> {
  if (!uri || typeof uri !== 'string') return '';
  try {
    const manipResult = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: maxDimension } }],
      { compress: quality, format: ImageManipulator.SaveFormat.JPEG }
    );
    return manipResult.uri;
  } catch {
    return uri;
  }
}
