export function downloadFile(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Give the browser time to start the download before it releases the file.
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
