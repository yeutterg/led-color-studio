import "./studio.css";
export const metadata = {
  title: "LED Color Studio",
  description: "Local spectral mixing and driver analysis.",
};
export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
