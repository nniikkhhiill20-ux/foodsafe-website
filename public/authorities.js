'use strict';
// Who to complain to about food safety, for every state and union territory.
//
// Contacts come from FSSAI's own consumer grievance lists (stg-old.fssai.gov.in/cms/helpdesk.php and
// the north/south/east/west region pages), read 26 Dec 2026. Exceptions, checked on the same day:
//   Jammu & Kashmir 104   - J&K Food & Drugs Administration press notes, Aug and Sep 2026
//   Telangana             - Telangana government's TG SAFE account on X
//   Tamil Nadu portal     - launched by the state's food safety department (DT Next)
//   Kerala portal         - foodsafety.kerala.gov.in FAQ
// Personal addresses of named officers are left out on purpose. A state with no contacts here has none
// on FSSAI's list; the page then says so and offers only the national channel.
//
// form: which set of answers the state's own channel wants (see report.js).
// offices: regional offices; the restaurant's district decides which one is shown.
(function () {
  var FDA = 'Food and Drug Administration', CFS = 'Commissioner of Food Safety';
  var STATES = {
    AN: { n: 'Andaman and Nicobar Islands', a: CFS },
    AP: { n: 'Andhra Pradesh', a: CFS, mail: ['jfcandhra@gmail.com'] },
    AR: { n: 'Arunachal Pradesh', a: CFS, tel: ['0360-2244513'] },
    AS: { n: 'Assam', a: CFS, mail: ['foodsafety.assam@gmail.com'] },
    BR: { n: 'Bihar', a: CFS, mail: ['fsohqfsdbihar@gmail.com', 'health-bih@nic.in'] },
    CH: { n: 'Chandigarh', a: CFS, tel: ['0172-2752128'], mail: ['foodcomplaintchandigarh@gmail.com'] },
    CG: { n: 'Chhattisgarh', a: FDA, tel: ['9340597097'] },
    DH: { n: 'Dadra and Nagar Haveli and Daman and Diu', a: CFS, tel: ['104'], mail: ['fooddept.dnh@gmail.com'] },
    DL: { n: 'Delhi', a: 'Department of Food Safety', tel: ['1800113921', '011-23413494'], mail: ['cfss.delhi@nic.in'] },
    GA: { n: 'Goa', a: 'Directorate of Food and Drugs Administration', tel: ['0832-2459226', '0832-2459230'], mail: ['off-dfda.goa@nic.in'] },
    GJ: { n: 'Gujarat', a: 'Food and Drugs Control Administration', tel: ['18002335500'] },
    HR: { n: 'Haryana', a: FDA, tel: ['0172-2590001'], mail: ['jcfood.fda-hry@gov.in'] },
    HP: { n: 'Himachal Pradesh', a: CFS, tel: ['104', '1100'] },
    JK: { n: 'Jammu and Kashmir', a: 'Food and Drugs Administration', tel: ['104'], mail: ['cfsjandk@gmail.com'],
      offices: [{ n: 'Jammu division', districts: /jammu|samba|kathua|udhampur|reasi|doda|ramban|kishtwar|rajouri|poonch|punch/i, tel: '9419110590', mail: 'dycommissionerfoodsafetyjmu@gmail.com' }, { n: 'Kashmir division', districts: /srinagar|budgam|badgam|ganderbal|anantnag|kulgam|pulwama|shopian|shupiyan|baramulla|bandipora|bandipore|kupwara/i, tel: '7006247410', mail: 'dycomfoodsafetykashmir@gmail.com' }] },
    JH: { n: 'Jharkhand', a: CFS, mail: ['hlthdept.fdi@gmail.com'] },
    KA: { n: 'Karnataka', a: 'Food Safety and Standards department', tel: ['080-22270035'], mail: ['helpdeskfssakarnataka@gmail.com'] },
    KL: { n: 'Kerala', a: 'Commissionerate of Food Safety', tel: ['18004251125'], mail: ['foodsafetykerala@gmail.com'],
      web: { n: 'Eat Right Kerala complaint portal', url: 'https://www.eatright.foodsafety.kerala.gov.in/', form: 'kerala', note: 'Register with your mobile number, then choose Report Complaint.' } },
    LA: { n: 'Ladakh', a: CFS, mail: ['foodsafetyladakh@gmail.com'] },
    LD: { n: 'Lakshadweep', a: CFS },
    MP: { n: 'Madhya Pradesh', a: FDA, tel: ['0755-2660662'], mail: ['fdampbhopal@gmail.com'] },
    MH: { n: 'Maharashtra', a: FDA, tel: ['1800222365'],
      web: { n: 'Maharashtra FDA complaint portal', url: 'https://complaints.mahafda.in', form: 'maharashtra', note: 'Log in with your mobile number. They require a clear photo (for app orders, a screenshot of the order) and ask you to share your location.' } },
    MN: { n: 'Manipur', a: CFS, mail: ['manipurfssa@gmail.com'] },
    ML: { n: 'Meghalaya', a: CFS, tel: ['18003453687', '0364-2502122'], mail: ['schmeghalaya@gmail.com'] },
    MZ: { n: 'Mizoram', a: CFS },
    NL: { n: 'Nagaland', a: CFS, mail: ['foodsafetynagalandhelpline@gmail.com'] },
    OD: { n: 'Odisha', a: CFS,
      web: { n: 'Chief Minister’s grievance portal', url: 'https://cmgcodisha.gov.in', form: 'story', note: 'A general grievance portal. Say that it is for the Commissioner of Food Safety.' } },
    PY: { n: 'Puducherry', a: 'Department of Food Safety', tel: ['18004251082'] },
    PB: { n: 'Punjab', a: FDA,
      web: { n: 'Punjab public grievance portal', url: 'https://publicgrievancepb.gov.in', form: 'story', note: 'A general grievance portal. Say that it is for the food safety department.' } },
    RJ: { n: 'Rajasthan', a: CFS, tel: ['181'],
      web: { n: 'Rajasthan Sampark portal', url: 'https://sampark.rajasthan.gov.in', form: 'story', note: 'A general grievance portal. Say that it is for the Commissioner of Food Safety.' } },
    SK: { n: 'Sikkim', a: CFS },
    TN: { n: 'Tamil Nadu', a: 'Food Safety and Drug Administration Department', tel: ['044-29510400'], wa: '9444042322', mail: ['unnavupukar@gmail.com'],
      web: { n: 'Tamil Nadu food safety portal', url: 'https://foodsafety.tn.gov.in', form: 'story', note: 'In Tamil and English. You pick some answers from lists.' } },
    TS: { n: 'Telangana', a: CFS, tel: ['9100105795'], mail: ['telanganacfs@gmail.com'] },
    TR: { n: 'Tripura', a: CFS, tel: ['18003453849'],
      web: { n: 'Tripura grievance portal', url: 'https://grievance.tripura.gov.in', form: 'story', note: 'A general grievance portal. Say that it is for the food safety department.' } },
    UP: { n: 'Uttar Pradesh', a: 'Food Safety and Drug Administration', tel: ['18001805533'], mail: ['upfoodlicensecomplaint@gmail.com'] },
    UK: { n: 'Uttarakhand', a: 'Food Safety and Drug Administration', tel: ['18001804246', '1905'], mail: ['commis.fssauk@gmail.com'] },
    WB: { n: 'West Bengal', a: CFS, tel: ['104', '033-23330301'], mail: ['foodsafetywb@gmail.com'] },
  };
  var NATIONAL = { n: 'FSSAI Food Safety Connect', tel: ['1800112100'],
    web: { n: 'FSSAI Food Safety Connect', url: 'https://foscos.fssai.gov.in/consumergrievance/', form: 'fssai', note: 'Sign in with a mobile number or email. If the restaurant is not in their list, choose Other FBO (food business).' } };
  window.FSAuthorities = { states: STATES, national: NATIONAL };
})();
