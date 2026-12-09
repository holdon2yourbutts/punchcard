// The categorizing code the Cloud Functions reuse (bundled to functions/lib/shared.js by `npm run build:functions`),
// so the morning auto-sort follows exactly the same rules as the app.
export { assignCategory, categoryList, categoryOf, hasKeyword } from './bank';
export { merchantGroups, usableKeyword } from './claudeData';
