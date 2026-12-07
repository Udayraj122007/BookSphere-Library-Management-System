/* =========================================================
   BOOKSPHERE - SAMPLE BOOKS (for demo / presentation)
   Run once:  node seed.js
   Adds sample books only if the library has no books yet.
========================================================= */

const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(path.join(__dirname, 'library.db'));
db.exec('PRAGMA foreign_keys = ON;');

const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'books'").get();
if (!tableExists) {
  console.log("Database is empty. Run 'node server.js' once first, then run 'node seed.js'.");
  process.exit(1);
}

const count = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
if (count > 0) {
  console.log(`Library already has ${count} book(s). Nothing added.`);
  process.exit(0);
}

const samples = [
  { title: 'Data Structures and Algorithms Made Easy', author: 'Narasimha Karumanchi', category: 'Programming', copies: 4, rack: 'A1' },
  { title: 'Operating System Concepts', author: 'Abraham Silberschatz', category: 'Programming', copies: 3, rack: 'A2' },
  { title: 'Database System Concepts', author: 'Henry F. Korth', category: 'Database', copies: 3, rack: 'B1' },
  { title: 'Computer Networks', author: 'Andrew S. Tanenbaum', category: 'Programming', copies: 2, rack: 'A3' },
  { title: 'Discrete Mathematics and Its Applications', author: 'Kenneth H. Rosen', category: 'Mathematics', copies: 3, rack: 'C1' },
  { title: 'Engineering Physics', author: 'B. K. Pandey and S. Chaturvedi', category: 'Science', copies: 2, rack: 'D1' }
];

const insert = db.prepare(`
  INSERT INTO books (id, title, author, category, total_copies, available_copies, rack, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

db.exec('BEGIN');
try {
  samples.forEach((b, i) => {
    const id = 'B' + String(i + 1).padStart(3, '0');
    insert.run(id, b.title, b.author, b.category, b.copies, b.copies, b.rack, new Date().toISOString());
  });
  db.exec('COMMIT');
  console.log(`Added ${samples.length} sample books. Refresh the website to see them.`);
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}