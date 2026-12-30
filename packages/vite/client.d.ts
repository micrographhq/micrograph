declare module '*?micrograph' {
  const image: import('@micrograph/core/responsive').StaticImage;
  export default image;
}
// With other options, put micrograph last: './hero.jpg?quality=60&micrograph'
declare module '*&micrograph' {
  const image: import('@micrograph/core/responsive').StaticImage;
  export default image;
}
