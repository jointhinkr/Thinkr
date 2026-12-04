// Classes for the tutor application's class picker (Dec 4, 2026). Popular middle school, high school
// (regular and honors), AP, IB, Cambridge AICE, test prep and college intro courses. An applicant
// can also type a class that isn't here. Each entry: [name, kind], where kind picks the grade hints.
window.THINKR_CLASSES = (function () {
  var out = [];
  function add(kind, list) { list.forEach(function (n) { out.push([n, kind]); }); }
  // Middle school and 5th grade
  add("grade", ["5th Grade Math", "5th Grade Reading and Writing", "5th Grade Science",
    "Math 6", "Math 7", "Math 8", "Pre-Algebra", "Science 6", "Science 7", "Science 8",
    "Language Arts 6", "Language Arts 7", "Language Arts 8", "Civics (middle school)", "World History (middle school)",
    "US History (middle school)", "Geography (middle school)"]);
  // High school, regular and honors
  var hs = ["Algebra 1", "Geometry", "Algebra 2", "Precalculus", "Trigonometry", "Calculus", "Statistics",
    "Liberal Arts Math", "Math for College Readiness", "Biology", "Chemistry", "Physics", "Physical Science",
    "Earth and Space Science", "Environmental Science", "Marine Science", "Anatomy and Physiology", "Forensic Science",
    "English 9", "English 10", "English 11", "English 12", "Creative Writing", "Journalism",
    "World History", "US History", "US Government", "Economics", "World Geography", "Psychology", "Sociology",
    "Spanish 1", "Spanish 2", "Spanish 3", "Spanish 4", "Spanish for Spanish Speakers 1", "Spanish for Spanish Speakers 2",
    "French 1", "French 2", "French 3", "French 4", "Mandarin Chinese 1", "Mandarin Chinese 2", "Mandarin Chinese 3",
    "Latin 1", "Latin 2", "Latin 3", "Italian 1", "Italian 2", "Portuguese 1", "Portuguese 2", "German 1", "German 2",
    "Computer Science", "Intro to Programming (Python)", "Web Design", "Personal Finance", "Debate"];
  add("grade", hs);
  add("grade", hs.filter(function (n) { return !/Personal Finance|Liberal Arts|College Readiness/.test(n); }).map(function (n) { return n + " Honors"; }));
  // AP
  add("ap", ["AP 2-D Art and Design", "AP 3-D Art and Design", "AP African American Studies", "AP Art History",
    "AP Biology", "AP Calculus AB", "AP Calculus BC", "AP Chemistry", "AP Chinese Language and Culture",
    "AP Comparative Government and Politics", "AP Computer Science A", "AP Computer Science Principles", "AP Drawing",
    "AP English Language and Composition", "AP English Literature and Composition", "AP Environmental Science",
    "AP European History", "AP French Language and Culture", "AP German Language and Culture", "AP Human Geography",
    "AP Italian Language and Culture", "AP Japanese Language and Culture", "AP Latin", "AP Macroeconomics",
    "AP Microeconomics", "AP Music Theory", "AP Physics 1", "AP Physics 2", "AP Physics C: Electricity and Magnetism",
    "AP Physics C: Mechanics", "AP Precalculus", "AP Psychology", "AP Research", "AP Seminar",
    "AP Spanish Language and Culture", "AP Spanish Literature and Culture", "AP Statistics",
    "AP US Government and Politics", "AP US History", "AP World History: Modern"]);
  // IB, standard and higher level
  var ibBoth = ["IB Math: Analysis and Approaches", "IB Math: Applications and Interpretation", "IB Biology",
    "IB Chemistry", "IB Physics", "IB Computer Science", "IB English A: Language and Literature", "IB English A: Literature",
    "IB Spanish A: Language and Literature", "IB Spanish B", "IB French B", "IB Mandarin B", "IB German B", "IB History",
    "IB Economics", "IB Psychology", "IB Business Management", "IB Geography", "IB Global Politics", "IB Philosophy",
    "IB Digital Society", "IB Design Technology", "IB Sports Exercise and Health Science", "IB Visual Arts", "IB Music",
    "IB Theatre", "IB Film"];
  ibBoth.forEach(function (n) { out.push([n + " SL", "ib"]); out.push([n + " HL", "ib"]); });
  add("ib", ["IB Environmental Systems and Societies SL", "IB Spanish ab initio", "IB French ab initio", "IB Mandarin ab initio"]);
  add("ibcore", ["IB Theory of Knowledge", "IB Extended Essay"]);
  // Cambridge AICE (common in Florida)
  add("aice", ["AICE English General Paper", "AICE English Language", "AICE English Literature", "AICE Mathematics",
    "AICE Biology", "AICE Chemistry", "AICE Physics", "AICE Psychology", "AICE Marine Science",
    "AICE Environmental Management", "AICE European History", "AICE US History", "AICE Global Perspectives and Research",
    "AICE Spanish Language", "AICE Thinking Skills", "AICE Sociology", "AICE Economics", "AICE Business", "AICE Geography"]);
  // Tests
  add("test", ["SAT", "SAT Math", "SAT Reading and Writing", "ACT", "ACT Math", "ACT Science", "ACT English and Reading",
    "PSAT/NMSQT", "SSAT", "ISEE", "HSPT", "CLT"]);
  // College intro courses
  add("grade", ["College: Calculus I", "College: Calculus II", "College: Calculus III", "College: Linear Algebra",
    "College: Differential Equations", "College: Discrete Math", "College: Intro to Statistics", "College: College Algebra",
    "College: General Chemistry I", "College: General Chemistry II", "College: Organic Chemistry I", "College: Organic Chemistry II",
    "College: Biochemistry", "College: General Biology I", "College: General Biology II", "College: Cell Biology",
    "College: Genetics", "College: Physics I", "College: Physics II", "College: Intro to Psychology",
    "College: Principles of Microeconomics", "College: Principles of Macroeconomics", "College: Intro to Computer Science",
    "College: Data Structures", "College: English Composition I", "College: English Composition II",
    "College: Intro to Sociology", "College: Financial Accounting", "College: Managerial Accounting",
    "College: Intro to Philosophy", "College: US History Survey", "College: Public Speaking", "College: Spanish (any level)"]);
  return out;
})();
