'use strict';
// The FoodSafe Pro 23-point checklist: used by the self-audit and published in
// full on /how-we-work. Change it here and both update.
// Items are written in plain language for kitchen owners. "c" marks a
// critical item: a "No" there makes the overall risk high.
window.FS_CHECKLIST = [
  { id: 'staff', name: 'Staff hygiene', items: [
    ['s1', 'Food handlers wear clean aprons and head covers, and gloves when handling ready-to-eat food', 1],
    ['s2', 'Handwash station with running water, soap and a way to dry hands is next to the prep area', 1],
    ['s3', 'Staff who are ill, or have open cuts, are kept away from food', 1],
    ['s4', 'Medical fitness certificates for food handlers are on file and current', 0]] },
  { id: 'store', name: 'Storage & temperature', items: [
    ['t1', 'Fridges hold 5°C or colder and freezers −18°C or colder, checked and logged daily', 1],
    ['t2', 'Raw meat and fish are stored below and apart from cooked and ready-to-eat food', 1],
    ['t3', 'Stored food is covered, labelled and dated', 0],
    ['t4', 'Stock is used first-in, first-out and nothing past its date is on the shelves', 1]] },
  { id: 'cook', name: 'Cooking & handling', items: [
    ['k1', 'Hot food on hold stays at 60°C or hotter', 1],
    ['k2', 'Separate boards and knives are used for raw meat and for vegetables', 0],
    ['k3', 'Frying oil is checked and changed before it darkens or smokes, not reused for days', 0],
    ['k4', 'Water for cooking, drinking and ice is potable, with a recent water test report', 1]] },
  { id: 'clean', name: 'Cleaning & pests', items: [
    ['c1', 'A cleaning schedule is displayed and signed off each day', 0],
    ['c2', 'No signs of pests; pest control is done by a licensed agency, with service records', 1],
    ['c3', 'Drains are covered, and bins have lids and are emptied at least daily', 0],
    ['c4', 'Food-contact surfaces are cleaned and sanitised between tasks', 0]] },
  { id: 'prem', name: 'Premises & equipment', items: [
    ['p1', 'Floors, walls and ceilings in the kitchen are intact, with no peeling paint or damp', 0],
    ['p2', 'The kitchen has good lighting and a working exhaust or ventilation', 0],
    ['p3', 'Equipment is in good repair and thermometers are checked for accuracy', 0]] },
  { id: 'docs', name: 'Licence & records', items: [
    ['d1', 'A valid FSSAI licence or registration is displayed where customers can see it', 1],
    ['d2', 'At least one FoSTaC-trained food safety supervisor works each shift', 0],
    ['d3', 'Supplier list and purchase bills are kept, so ingredients can be traced', 0],
    ['d4', 'Customer complaints are recorded, with what was done about each one', 0]] }
];
