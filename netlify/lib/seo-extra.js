// Copy for the Dec 9 search pages (Cami's customers-marketing channel, /mnt/project-files/thinkr/seo/new-pages-dec9.md).
// Rules kept: prices only as "from $50 an hour", never the Thinkr fee; teen pages have no dollar amounts or pay split;
// no em dashes; language is never the hook.
const GUIDES = [
  { slug: "how-to-become-a-tutor-in-high-school",
    title: "How to Become a Tutor in High School (Miami) | Thinkr",
    description: "You don't need a degree to tutor. Here's how high school students in Miami start tutoring the classes they did well in, step by step.",
    h1: "How to become a tutor in high school",
    intro: ["If you did well in a class, you already know something a younger student needs: how that class actually works. Which units are hard, what the teacher's tests look like, and the trick that finally made it click. That's why families look for student tutors, and it's why you can start tutoring before you graduate."],
    sections: [
      { h2: "Step 1. Pick the classes you did well in", p: ["Start with courses where your grade or exam score shows you know the material. Think AP, IB, honors and standard classes, the SAT, or a language you speak at home. Tutoring the course you just finished is easiest, because the material is fresh."] },
      { h2: "Step 2. Get proof of your grade", p: ["Families want to know their tutor really knows the subject. Keep a transcript, a report card or an AP, IB or SAT score report handy. On Thinkr, SAT tutors scored 1450 or higher and ACT tutors 32 or higher."] },
      { h2: "Step 3. Practice explaining, not just solving", p: ["Being good at a class and being good at teaching it are different skills. Try explaining one hard problem out loud to a friend or a sibling. Good tutors ask questions, let the student try first and only step in when they're stuck."] },
      { h2: "Step 4. Decide when you can tutor", p: ["School, sports and activities come first. Pick a few hours a week that you can keep, even during test season. Online tutoring helps here, since there's no driving."] },
      { h2: "Step 5. Apply somewhere that does the hard parts for you", p: ["Finding families, scheduling, payments and safety checks take time. A tutoring network handles them so you can focus on teaching."] },
      { h2: "How tutoring on Thinkr works", list: [
        "Apply with proof of your grade for each course you want to teach.",
        "We check your grades with a transcript or score report, search the public sex offender registry and check your birthday against your legal government ID.",
        "Do a short demo session.",
        "Choose your own weekly hours. Sessions are online on Google Meet.",
        "Families find you by course, and you only teach courses you've shown proof for."] },
    ] },
  { slug: "jobs-for-high-school-students-miami",
    title: "Jobs for High School Students in Miami: A Flexible Option | Thinkr",
    description: "Looking for a job in high school in Miami? Compare common teen jobs and see why online tutoring fits around school, sports and practice.",
    h1: "Jobs for high school students in Miami",
    intro: ["Most teen jobs in Miami ask for fixed shifts, a ride and weekends. That's hard to fit around AP classes, practice and everything else. Here's an honest look at the usual options, and one that works from home."],
    sections: [
      { h2: "Common jobs for teens in Miami", list: [
        "Restaurants and cafes: steady hours, but evening and weekend shifts.",
        "Retail: good experience, busy during the holidays.",
        "Lifeguarding and summer camps: great in summer, harder during the school year.",
        "Babysitting and pet sitting: flexible, but it depends on who you know.",
        "Tutoring: you choose your hours, and you can do it online from home."] },
      { h2: "Why tutoring fits a student's schedule", list: [
        "You set your own weekly hours, so a tournament or a game doesn't cost you the job.",
        "There's no commute. Sessions happen online.",
        "You use what you already know, from the classes you did well in.",
        "It looks good on a college application, because you're teaching, not just working."] },
      { h2: "What you need to start", p: ["Proof of your grade in the class you want to teach, a quiet place with a laptop and a few hours a week. On Thinkr, we check your grades and your ID, you do a short demo session, and then families can book you."] },
    ] },
  { slug: "how-to-make-money-as-a-teen",
    title: "How to Make Money as a Teen (Honest Ideas That Work) | Thinkr",
    description: "Realistic ways for teens to earn money, from babysitting to selling things you make, plus how tutoring the classes you're good at works.",
    h1: "How to make money as a teen",
    intro: ["You don't need a car or a full-time schedule to earn money in high school. These ideas work for most students, and a few of them build skills colleges notice."],
    sections: [
      { h2: "1. Tutoring", p: ["If you did well in a class, younger students will pay for your help. It's flexible, it's online and it uses what you already know. More on this below."] },
      { h2: "2. Babysitting and pet sitting", p: ["Great if families in your neighborhood know you. Ask your parents' friends and neighbors first."] },
      { h2: "3. Selling things you make or no longer use", p: ["Art, baked goods, clothes you've outgrown. Ask a parent before you sell online."] },
      { h2: "4. Part-time jobs", p: ["Restaurants, stores and camps hire teens. Expect set shifts and some weekends."] },
      { h2: "5. Coaching or teaching a skill", p: ["Sports, music, dance or coding for younger kids, if you're good at it."] },
      { h2: "Tutoring, in more detail", p: ["Tutoring is one of the few teen jobs where your grades are the qualification. On Thinkr:"], list: [
        "You tutor courses where you can show proof of your grade.",
        "You pick your hours each week.",
        "Sessions are online on Google Meet, so there's no driving.",
        "Thinkr finds the families, handles scheduling and payments, and checks every tutor."] },
    ] },
  { slug: "do-you-need-a-certificate-to-tutor",
    title: "Do You Need a Certificate to Tutor? | Thinkr",
    description: "Short answer: no. Private tutors in Florida don't need a teaching certificate. Here's what families actually look for instead.",
    h1: "Do you need a certificate to tutor?",
    intro: ["Short answer: no. In Florida, you don't need a teaching certificate or a license to work as a private tutor. Certificates are for teachers in schools. Families hiring a tutor care more about whether that person really knows the class."],
    faq: true,
    sections: [
      { h2: "What families look for instead", list: [
        "Proof you did well in the course, like a transcript or a score report.",
        "That you can explain things clearly and patiently.",
        "That you're who you say you are, and that the sessions are safe."] },
      { h2: "How Thinkr checks tutors", p: ["Before anyone tutors on Thinkr, we check their grades with a transcript or score report, search the public sex offender registry and check that their birthday matches their legal government ID. Tutors can only teach courses they've shown proof for, and every session is recorded on Google Meet with the family's consent."] },
      { h2: "Can high school students tutor?", p: ["Yes. Many of the best tutors for a class are students who took it recently, because they know which topics are hard and how the class is taught."] },
    ] },
];

const REASONS = [
  ["Matched to your exact course.", "AP, IB, SAT prep, honors and standard classes, so your tutor knows the material and how it's taught."],
  ["Proof of how they did.", "Every tutor's profile shows the grade or exam score they earned. We check a transcript or score report before they can teach a subject."],
  ["They remember what was hard.", "Tutors took the course recently, so they know which topics trip students up and how to explain them."],
  ["Help when you need it.", "Tutors set their own weekly hours, and some take same-day sessions. Look for the Last-minute OK badge."],
  ["Matched by learning style.", "Start with a free 10-minute video call and we'll pick a tutor whose teaching style fits."],
];

const AREAS = [
  { slug: "coral-gables", city: "Coral Gables",
    title: "Online Tutoring in Coral Gables, FL | Thinkr",
    description: "One-on-one online tutoring for Coral Gables students, from tutors who recently took the same course. AP, IB, SAT and more. From $50 an hour.",
    intro: "Coral Gables students juggle demanding AP and IB schedules with sports, music and everything else. Thinkr matches them with tutors who recently took the same course, online, at times that fit around the rest of the week.",
    popular: ["AP Calculus", "AP US History", "IB courses", "Chemistry", "SAT prep"] },
  { slug: "pinecrest", city: "Pinecrest",
    title: "Online Tutoring in Pinecrest, FL | Thinkr",
    description: "Online tutoring for Pinecrest students in middle and high school. Tutors matched to your exact course, with grades checked. From $50 an hour.",
    intro: "From 5th grade math to AP exams, Pinecrest families use Thinkr to find a tutor who knows the exact class. Sessions are online, so there's no driving between practice and home.",
    popular: ["Algebra 1", "Geometry", "Biology", "AP English Language", "SAT prep"] },
  { slug: "kendall", city: "Kendall",
    title: "Online Tutoring in Kendall, FL | Thinkr",
    description: "One-on-one online tutoring for Kendall students, matched to the exact course. Free 10-minute call to find the right tutor. From $50 an hour.",
    intro: "Kendall students get help from tutors who recently took the same class and earned a strong grade in it. Start with a free call and we'll match your student by course and learning style.",
    popular: ["Algebra 2", "Precalculus", "Chemistry", "AP World History", "SAT prep"] },
  { slug: "doral", city: "Doral",
    title: "Online Tutoring in Doral, FL | Thinkr",
    description: "Online tutoring for Doral students from 5th grade through college. Tutors with checked grades, matched to your exact course. From $50 an hour.",
    intro: "Doral families use Thinkr for homework help, test review and exam prep, with tutors matched to the student's exact course. Every session is online and recorded with your consent.",
    popular: ["Geometry", "Algebra 1", "Biology", "AP Statistics", "SAT prep"] },
];

module.exports = { GUIDES, REASONS, AREAS };
