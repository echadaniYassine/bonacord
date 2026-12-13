// Purchase categories: a fixed list, so the "top categories" report adds up
// cleanly. The same list is the CHECK constraint on requests.category
// (db/migrations/1765530000005_request-category.sql) and the form's select.
// Labels live in the dictionaries under "categories.<CODE>".
export const CATEGORIES = Object.freeze(["HARDWARE", "SOFTWARE", "FURNITURE", "SERVICES", "TRAINING", "SUPPLIES"]);