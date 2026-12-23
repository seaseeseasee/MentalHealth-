// Assessment definitions and scoring, shared by the web app and the API.
// Only erasable TypeScript syntax is used so Node can run this file directly.

export type Level = 'good' | 'mild' | 'moderate' | 'severe';
export type CategoryId = 'mood' | 'strength' | 'life' | 'work';
export type Sex = 'male' | 'female';

export interface Option {
  label: string;
  value: number;
}

export interface Item {
  text: string;
  reverse?: boolean;
  options?: Option[];
  domain?: string;
}

export interface Band {
  min: number;
  max: number;
  level: Level;
  label: string;
  summary: string;
  advice: string[];
}

export interface Domain {
  id: string;
  label: string;
}

export interface Assessment {
  id: string;
  code: string;
  name: string;
  category: CategoryId;
  icon: string;
  minutes: number;
  status: 'standard' | 'draft';
  source: string;
  intro: string;
  prompt: string;
  scale: Option[];
  items: Item[];
  direction: 'higher-better' | 'lower-better';
  bands?: Band[];
  bandsBySex?: Record<Sex, Band[]>;
  askSex?: boolean;
  crisisItem?: number;
  domains?: Domain[];
}

export interface DomainScore {
  id: string;
  label: string;
  score: number;
  max: number;
}

export interface ScoreResult {
  score: number;
  max: number;
  band: Band;
  crisis: boolean;
  domains: DomainScore[];
}

export const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: 'mood', label: 'อารมณ์และความสุข' },
  { id: 'strength', label: 'จุดแข็งทางใจ' },
  { id: 'life', label: 'พฤติกรรมและการใช้ชีวิต' },
  { id: 'work', label: 'สมองและการทำงาน' }
];

const freq4: Option[] = [
  { label: 'ไม่เคยเลย', value: 0 },
  { label: 'นานๆ ครั้ง', value: 1 },
  { label: 'ค่อนข้างบ่อย', value: 2 },
  { label: 'เกือบทุกวัน', value: 3 }
];

const truth4: Option[] = [
  { label: 'ไม่จริงเลย', value: 0 },
  { label: 'จริงบางครั้ง', value: 1 },
  { label: 'ค่อนข้างจริง', value: 2 },
  { label: 'จริงมาก', value: 3 }
];

const HELP_ADVICE = 'คุยกับแพทย์ นักจิตวิทยา หรือโทรสายด่วนสุขภาพจิต 1323 (ฟรี 24 ชม.)';

export const ASSESSMENTS: Assessment[] = [
  {
    id: 'thi15',
    code: 'THI-15',
    name: 'ดัชนีชี้วัดความสุขคนไทย',
    category: 'mood',
    icon: 'smile',
    minutes: 5,
    status: 'standard',
    source: 'กรมสุขภาพจิต',
    intro: 'สำรวจความสุขและสุขภาพจิตโดยรวม ทั้งความพึงพอใจในชีวิต การจัดการอารมณ์ และสัมพันธภาพกับครอบครัว',
    prompt: 'ในช่วง 1 เดือนที่ผ่านมา คุณรู้สึกเช่นนี้มากน้อยแค่ไหน',
    scale: [
      { label: 'ไม่เลย', value: 0 },
      { label: 'เล็กน้อย', value: 1 },
      { label: 'มาก', value: 2 },
      { label: 'มากที่สุด', value: 3 }
    ],
    items: [
      { text: 'รู้สึกพึงพอใจในชีวิต' },
      { text: 'รู้สึกสบายใจ' },
      { text: 'รู้สึกภูมิใจในตนเอง' },
      { text: 'รู้สึกเบื่อหน่ายท้อแท้กับการดำเนินชีวิตประจำวัน', reverse: true },
      { text: 'รู้สึกผิดหวังในตนเอง', reverse: true },
      { text: 'รู้สึกว่าชีวิตมีแต่ความทุกข์', reverse: true },
      { text: 'สามารถทำใจยอมรับได้ เมื่อมีปัญหาที่ยากจะแก้ไข' },
      { text: 'มั่นใจว่าจะควบคุมอารมณ์ได้ เมื่อมีเหตุการณ์คับขันหรือร้ายแรงเกิดขึ้น' },
      { text: 'มั่นใจที่จะเผชิญกับเหตุการณ์ร้ายแรงที่เกิดขึ้นในชีวิต' },
      { text: 'รู้สึกเห็นอกเห็นใจเมื่อผู้อื่นมีทุกข์' },
      { text: 'รู้สึกเป็นสุขในการช่วยเหลือผู้อื่นที่มีปัญหา' },
      { text: 'ให้ความช่วยเหลือแก่ผู้อื่นเมื่อมีโอกาส' },
      { text: 'รู้สึกมั่นคงปลอดภัยเมื่ออยู่ในครอบครัว' },
      { text: 'หากป่วยหนัก เชื่อว่าครอบครัวจะดูแลเป็นอย่างดี' },
      { text: 'สมาชิกในครอบครัวมีความรักและผูกพันต่อกัน' }
    ],
    direction: 'higher-better',
    bands: [
      { min: 0, max: 27, level: 'moderate', label: 'ต่ำกว่าคนทั่วไป', summary: 'ช่วงนี้ความสุขของคุณอาจลดลงกว่าที่เคย ลองสังเกตว่ามีเรื่องไหนที่กำลังกดดันใจอยู่ และให้เวลากับการดูแลตัวเองมากขึ้น', advice: ['ทำกิจกรรมเล็กๆ ที่เคยทำแล้วมีความสุข', 'พูดคุยกับคนที่ไว้ใจเรื่องที่ไม่สบายใจ', 'ถ้ารู้สึกแบบนี้ต่อเนื่อง ' + HELP_ADVICE] },
      { min: 28, max: 34, level: 'mild', label: 'เท่ากับคนทั่วไป', summary: 'สุขภาพจิตของคุณอยู่ในระดับเดียวกับคนทั่วไป มีทั้งวันที่ดีและวันที่เหนื่อยเป็นเรื่องปกติ', advice: ['รักษากิจวัตรที่ช่วยให้ใจสบาย', 'นอนหลับพักผ่อนให้เพียงพอ', 'หาเวลาทำสิ่งที่ชอบสัปดาห์ละหลายครั้ง'] },
      { min: 35, max: 45, level: 'good', label: 'ดีกว่าคนทั่วไป', summary: 'เยี่ยมเลย! ใจคุณแข็งแรงและมีความสุขดี คุณมีทั้งความพอใจในชีวิตและคนรอบข้างที่อบอุ่น', advice: ['แบ่งปันพลังบวกให้คนรอบข้าง', 'รักษาสมดุลงานและชีวิตส่วนตัว', 'กลับมาเช็กใจเป็นระยะ'] }
    ]
  },
  {
    id: 'st5',
    code: 'ST-5',
    name: 'แบบประเมินความเครียด',
    category: 'mood',
    icon: 'wave',
    minutes: 2,
    status: 'standard',
    source: 'กรมสุขภาพจิต',
    intro: 'เช็กระดับความเครียดจากอาการที่พบบ่อย เช่น การนอน สมาธิ และอารมณ์หงุดหงิด',
    prompt: 'ในช่วง 2–4 สัปดาห์ที่ผ่านมา คุณมีอาการนี้บ่อยแค่ไหน',
    scale: [
      { label: 'แทบไม่มี', value: 0 },
      { label: 'เป็นบางครั้ง', value: 1 },
      { label: 'บ่อยครั้ง', value: 2 },
      { label: 'เป็นประจำ', value: 3 }
    ],
    items: [
      { text: 'มีปัญหาการนอน นอนไม่หลับหรือนอนมาก' },
      { text: 'มีสมาธิน้อยลง' },
      { text: 'หงุดหงิด กระวนกระวาย หรือว้าวุ่นใจ' },
      { text: 'รู้สึกเบื่อ เซ็ง' },
      { text: 'ไม่อยากพบปะผู้คน' }
    ],
    direction: 'lower-better',
    bands: [
      { min: 0, max: 4, level: 'good', label: 'เครียดน้อย', summary: 'ความเครียดของคุณอยู่ในระดับน้อย จัดการได้ดีในชีวิตประจำวัน', advice: ['ออกกำลังกายสม่ำเสมอ', 'นอนหลับให้เพียงพอ', 'รักษากิจกรรมผ่อนคลายที่ทำอยู่'] },
      { min: 5, max: 7, level: 'mild', label: 'เครียดปานกลาง', summary: 'คุณมีความเครียดพอสมควร ซึ่งเกิดได้ในชีวิตประจำวัน ลองหาเวลาพักใจบ้างนะ', advice: ['ฝึกหายใจคลายเครียดวันละ 5 นาที', 'แบ่งงานใหญ่เป็นงานย่อย', 'ทำกิจกรรมที่ชอบเพื่อพักใจ'] },
      { min: 8, max: 9, level: 'moderate', label: 'เครียดมาก', summary: 'ความเครียดเริ่มส่งผลต่อการนอนและอารมณ์ของคุณ ควรหาวิธีผ่อนคลายและปรับสมดุลชีวิต', advice: ['ระบายความรู้สึกกับคนที่ไว้ใจ', 'ลดภาระที่ไม่จำเป็นลงบ้าง', 'ถ้ายังเครียดต่อเนื่อง ' + HELP_ADVICE] },
      { min: 10, max: 15, level: 'severe', label: 'เครียดมากที่สุด', summary: 'คุณกำลังแบกความเครียดไว้มาก ซึ่งอาจกระทบสุขภาพกายและใจ การได้คุยกับผู้เชี่ยวชาญจะช่วยได้มาก', advice: [HELP_ADVICE, 'บอกคนใกล้ชิดให้รู้ว่าคุณกำลังเหนื่อย', 'พักจากสิ่งที่กดดันเท่าที่ทำได้'] }
    ]
  },
  {
    id: 'phq9',
    code: 'PHQ-9',
    name: 'แบบประเมินภาวะซึมเศร้า',
    category: 'mood',
    icon: 'cloud',
    minutes: 3,
    status: 'standard',
    source: 'PHQ-9 (Kroenke et al., 2001)',
    intro: 'คัดกรองอาการซึมเศร้า 9 ด้าน เพื่อดูว่าอาการส่งผลต่อชีวิตประจำวันมากน้อยเพียงใด',
    prompt: 'ในช่วง 2 สัปดาห์ที่ผ่านมา คุณมีอาการนี้บ่อยแค่ไหน',
    scale: [
      { label: 'ไม่มีเลย', value: 0 },
      { label: 'มีบางวัน', value: 1 },
      { label: 'ค่อนข้างบ่อย', value: 2 },
      { label: 'เกือบทุกวัน', value: 3 }
    ],
    items: [
      { text: 'เบื่อ ไม่สนใจอยากทำอะไร' },
      { text: 'ไม่สบายใจ ซึมเศร้า หรือท้อแท้' },
      { text: 'หลับยาก หลับๆ ตื่นๆ หรือหลับมากไป' },
      { text: 'เหนื่อยง่าย หรือไม่ค่อยมีแรง' },
      { text: 'เบื่ออาหาร หรือกินมากเกินไป' },
      { text: 'รู้สึกไม่ดีกับตัวเอง คิดว่าตัวเองล้มเหลว หรือทำให้ครอบครัวผิดหวัง' },
      { text: 'สมาธิไม่ดีเวลาทำอะไร เช่น ดูทีวี ฟังวิทยุ หรือทำงานที่ต้องใช้ความตั้งใจ' },
      { text: 'พูดหรือทำอะไรช้าลงจนคนอื่นสังเกตเห็น หรือกระสับกระส่ายอยู่ไม่นิ่ง' },
      { text: 'คิดทำร้ายตนเอง หรือคิดว่าถ้าตายไปคงจะดี' }
    ],
    direction: 'lower-better',
    crisisItem: 8,
    bands: [
      { min: 0, max: 4, level: 'good', label: 'ไม่มีหรือมีน้อยมาก', summary: 'ไม่พบอาการซึมเศร้าที่ชัดเจน ใจคุณยังแข็งแรงดี', advice: ['ทำกิจกรรมที่ชอบอย่างสม่ำเสมอ', 'ขยับร่างกายทุกวัน', 'กลับมาเช็กใจเป็นระยะ'] },
      { min: 5, max: 9, level: 'mild', label: 'ระดับเล็กน้อย', summary: 'มีอาการบางอย่างเล็กน้อย อาจมาจากความเหนื่อยล้าหรือความเครียดช่วงนี้ ลองดูแลตัวเองเพิ่มขึ้นนะ', advice: ['เข้านอนและตื่นให้เป็นเวลา', 'ออกไปรับแสงแดดยามเช้า', 'ทำแบบประเมินซ้ำใน 2 สัปดาห์'] },
      { min: 10, max: 14, level: 'moderate', label: 'ระดับปานกลาง', summary: 'ช่วงนี้ใจคุณอาจเหนื่อยกว่าปกติ อาการเริ่มกระทบการนอนและพลังในแต่ละวัน การได้คุยกับผู้เชี่ยวชาญจะช่วยให้เข้าใจตัวเองมากขึ้น', advice: ['เข้านอนและตื่นให้เป็นเวลาเดิมทุกวัน', 'ขยับร่างกายเบาๆ วันละ 20 นาที', 'เล่าความรู้สึกให้คนที่ไว้ใจฟัง'] },
      { min: 15, max: 19, level: 'severe', label: 'ค่อนข้างรุนแรง', summary: 'อาการของคุณค่อนข้างมากและน่าจะกระทบชีวิตประจำวัน ควรพบแพทย์หรือนักจิตวิทยาเพื่อรับการดูแลที่เหมาะสม', advice: [HELP_ADVICE, 'บอกคนใกล้ชิดให้รู้ว่าคุณต้องการกำลังใจ', 'อย่าเผชิญเรื่องนี้คนเดียว'] },
      { min: 20, max: 27, level: 'severe', label: 'ระดับรุนแรง', summary: 'อาการของคุณอยู่ในระดับรุนแรง สิ่งสำคัญที่สุดตอนนี้คือการได้รับความช่วยเหลือจากผู้เชี่ยวชาญโดยเร็ว', advice: [HELP_ADVICE, 'ขอให้คนใกล้ชิดอยู่ด้วยหรือพาไปพบแพทย์', 'หากรู้สึกไม่ปลอดภัย ไปโรงพยาบาลใกล้บ้านหรือโทร 1669'] }
    ]
  },
  {
    id: 'eq',
    code: 'EQ',
    name: 'ความฉลาดทางอารมณ์ ดี เก่ง สุข',
    category: 'strength',
    icon: 'star',
    minutes: 5,
    status: 'draft',
    source: 'ฉบับคัดกรองโดยทีมพัฒนา (ยังไม่ใช่แบบประเมิน EQ 52 ข้อของกรมสุขภาพจิต)',
    intro: 'สำรวจความฉลาดทางอารมณ์ 3 ด้าน คือ ดี (ควบคุมตนเองและเข้าใจผู้อื่น) เก่ง (มุ่งมั่นและแก้ปัญหา) และสุข (พอใจในชีวิตและมีความสงบ)',
    prompt: 'ข้อความนี้ตรงกับตัวคุณมากน้อยแค่ไหน',
    scale: truth4,
    domains: [
      { id: 'good', label: 'ดี' },
      { id: 'smart', label: 'เก่ง' },
      { id: 'happy', label: 'สุข' }
    ],
    items: [
      { text: 'เมื่อโกรธ ฉันสงบสติอารมณ์ได้ก่อนจะพูดหรือทำอะไรลงไป', domain: 'good' },
      { text: 'ฉันเข้าใจความรู้สึกของคนอื่นแม้เขาไม่ได้พูดออกมา', domain: 'good' },
      { text: 'ฉันยอมรับได้เมื่อตัวเองทำผิด', domain: 'good' },
      { text: 'ฉันรับฟังความคิดเห็นที่ต่างจากตัวเองได้', domain: 'good' },
      { text: 'ฉันพร้อมช่วยเหลือคนอื่นโดยไม่หวังสิ่งตอบแทน', domain: 'good' },
      { text: 'เมื่อตั้งเป้าหมายแล้ว ฉันพยายามทำจนสำเร็จ', domain: 'smart' },
      { text: 'เมื่อเจอปัญหา ฉันหาทางออกได้หลายทาง', domain: 'smart' },
      { text: 'ฉันกล้าบอกความต้องการของตัวเองอย่างเหมาะสม', domain: 'smart' },
      { text: 'ฉันปรับตัวได้เมื่อแผนที่วางไว้เปลี่ยนไป', domain: 'smart' },
      { text: 'ฉันเข้ากับคนใหม่ๆ ได้ไม่ยาก', domain: 'smart' },
      { text: 'ฉันรู้สึกภูมิใจในตัวเอง', domain: 'happy' },
      { text: 'ฉันพอใจกับชีวิตที่เป็นอยู่', domain: 'happy' },
      { text: 'ฉันหาความสุขได้จากเรื่องเล็กๆ ในแต่ละวัน', domain: 'happy' },
      { text: 'ฉันรู้สึกสงบและผ่อนคลายได้เมื่อต้องการ', domain: 'happy' },
      { text: 'ฉันมองเห็นด้านดีของสถานการณ์ต่างๆ', domain: 'happy' }
    ],
    direction: 'higher-better',
    bands: [
      { min: 0, max: 22, level: 'moderate', label: 'ควรพัฒนา', summary: 'ความฉลาดทางอารมณ์ของคุณยังพัฒนาเพิ่มได้ ดูคะแนนรายด้านเพื่อเลือกจุดที่อยากเริ่มฝึก', advice: ['ฝึกสังเกตและตั้งชื่ออารมณ์ของตัวเองวันละครั้ง', 'ลองหายใจลึกๆ 3 ครั้งก่อนตอบโต้เมื่อโกรธ', 'เขียนสิ่งที่ขอบคุณวันละ 3 อย่าง'] },
      { min: 23, max: 33, level: 'mild', label: 'ระดับปกติ', summary: 'ความฉลาดทางอารมณ์ของคุณอยู่ในเกณฑ์ปกติ มีจุดแข็งที่ใช้ได้ดีในชีวิตประจำวัน', advice: ['ต่อยอดด้านที่ได้คะแนนสูง', 'ฝึกด้านที่คะแนนน้อยทีละนิด', 'ฟังคนอื่นให้จบก่อนตอบ'] },
      { min: 34, max: 45, level: 'good', label: 'ระดับสูง', summary: 'คุณเข้าใจและจัดการอารมณ์ได้ดี ทั้งกับตัวเองและคนรอบข้าง', advice: ['เป็นที่ปรึกษาให้คนรอบข้าง', 'รักษาสมดุลระหว่างดูแลคนอื่นกับดูแลตัวเอง', 'กลับมาเช็กใจเป็นระยะ'] }
    ]
  },
  {
    id: 'rq',
    code: 'RQ',
    name: 'พลังสุขภาพจิต',
    category: 'strength',
    icon: 'sprout',
    minutes: 2,
    status: 'draft',
    source: 'ฉบับสั้นโดยทีมพัฒนา (ฉบับเต็มของกรมสุขภาพจิตมี 20 ข้อ)',
    intro: 'วัดความสามารถในการฟื้นตัวและกลับมาตั้งหลักได้เมื่อเจอเรื่องยาก',
    prompt: 'ข้อความนี้ตรงกับตัวคุณมากน้อยแค่ไหน',
    scale: truth4,
    items: [
      { text: 'เมื่อเจอปัญหา ฉันกลับมาตั้งหลักได้เร็ว' },
      { text: 'ฉันมองเห็นทางออกได้แม้ในสถานการณ์ที่ยาก' },
      { text: 'ฉันมีคนที่พึ่งพาได้เมื่อลำบาก' },
      { text: 'ฉันควบคุมอารมณ์ได้เมื่อเจอเรื่องกดดัน' },
      { text: 'ฉันเชื่อว่าตัวเองจะผ่านเรื่องยากไปได้' }
    ],
    direction: 'higher-better',
    bands: [
      { min: 0, max: 5, level: 'moderate', label: 'ควรเสริมพลังใจ', summary: 'ช่วงนี้พลังใจของคุณอาจลดลง เป็นเรื่องปกติที่ทุกคนจะมีช่วงเหนื่อย ลองเติมพลังทีละน้อย', advice: ['นึกถึงเรื่องยากที่เคยผ่านมาได้', 'ขอความช่วยเหลือจากคนที่ไว้ใจ', 'ตั้งเป้าหมายเล็กๆ ที่ทำได้ในวันนี้'] },
      { min: 6, max: 10, level: 'mild', label: 'ระดับปานกลาง', summary: 'คุณมีพลังใจพอสมควรในการรับมือกับปัญหา และยังเสริมให้แข็งแรงขึ้นได้อีก', advice: ['ดูแลความสัมพันธ์กับคนสำคัญ', 'ฝึกมองหาสิ่งที่ควบคุมได้', 'พักให้เพียงพอเมื่อเหนื่อย'] },
      { min: 11, max: 15, level: 'good', label: 'พลังใจดี', summary: 'คุณมีพลังใจที่แข็งแรง ฟื้นตัวจากเรื่องยากได้ดี', advice: ['แบ่งปันวิธีรับมือของคุณให้คนอื่น', 'รักษากิจวัตรที่ช่วยให้ใจแข็งแรง', 'กลับมาเช็กใจเป็นระยะ'] }
    ]
  },
  {
    id: 'auditc',
    code: 'AUDIT-C',
    name: 'การดื่มแอลกอฮอล์',
    category: 'life',
    icon: 'glass',
    minutes: 1,
    status: 'standard',
    source: 'AUDIT-C (WHO / Bush et al., 1998)',
    intro: 'คัดกรองพฤติกรรมการดื่มแอลกอฮอล์ 3 ข้อ เกณฑ์ความเสี่ยงต่างกันระหว่างชายและหญิง (1 ดื่มมาตรฐาน ≈ เบียร์ 1 กระป๋อง หรือเหล้า 1 ฝา)',
    prompt: 'ในช่วง 1 ปีที่ผ่านมา',
    askSex: true,
    scale: [],
    items: [
      { text: 'คุณดื่มเครื่องดื่มที่มีแอลกอฮอล์บ่อยแค่ไหน', options: [
        { label: 'ไม่เคยดื่ม', value: 0 }, { label: 'เดือนละครั้งหรือน้อยกว่า', value: 1 }, { label: '2–4 ครั้งต่อเดือน', value: 2 }, { label: '2–3 ครั้งต่อสัปดาห์', value: 3 }, { label: '4 ครั้งขึ้นไปต่อสัปดาห์', value: 4 }
      ] },
      { text: 'ในวันที่ดื่ม โดยทั่วไปคุณดื่มกี่ดื่มมาตรฐาน', options: [
        { label: '1–2 ดื่ม', value: 0 }, { label: '3–4 ดื่ม', value: 1 }, { label: '5–6 ดื่ม', value: 2 }, { label: '7–9 ดื่ม', value: 3 }, { label: '10 ดื่มขึ้นไป', value: 4 }
      ] },
      { text: 'บ่อยแค่ไหนที่คุณดื่มตั้งแต่ 6 ดื่มมาตรฐานขึ้นไปในครั้งเดียว', options: [
        { label: 'ไม่เคย', value: 0 }, { label: 'น้อยกว่าเดือนละครั้ง', value: 1 }, { label: 'เดือนละครั้ง', value: 2 }, { label: 'สัปดาห์ละครั้ง', value: 3 }, { label: 'ทุกวันหรือเกือบทุกวัน', value: 4 }
      ] }
    ],
    direction: 'lower-better',
    bandsBySex: {
      male: [
        { min: 0, max: 3, level: 'good', label: 'ความเสี่ยงต่ำ', summary: 'การดื่มของคุณอยู่ในระดับความเสี่ยงต่ำ', advice: ['ดื่มน้ำเปล่าสลับเมื่อต้องดื่ม', 'ไม่ดื่มแล้วขับ', 'รักษาระดับนี้ไว้'] },
        { min: 4, max: 7, level: 'moderate', label: 'ดื่มแบบเสี่ยง', summary: 'การดื่มของคุณเริ่มมีความเสี่ยงต่อสุขภาพ ลองตั้งเป้าลดปริมาณหรือความถี่ลง', advice: ['กำหนดวันงดดื่มในแต่ละสัปดาห์', 'ตั้งจำนวนดื่มสูงสุดก่อนเริ่มดื่ม', 'ปรึกษาสายด่วนเลิกเหล้า 1413 ได้'] },
        { min: 8, max: 12, level: 'severe', label: 'ความเสี่ยงสูง', summary: 'การดื่มของคุณอยู่ในระดับที่เสี่ยงสูงต่อสุขภาพกายและใจ ควรปรึกษาผู้เชี่ยวชาญ', advice: ['ปรึกษาแพทย์หรือสายด่วนเลิกเหล้า 1413', 'อย่าหยุดดื่มทันทีเองหากดื่มหนักทุกวัน ควรอยู่ในการดูแลของแพทย์', 'บอกคนใกล้ชิดให้ช่วยสนับสนุน'] }
      ],
      female: [
        { min: 0, max: 2, level: 'good', label: 'ความเสี่ยงต่ำ', summary: 'การดื่มของคุณอยู่ในระดับความเสี่ยงต่ำ', advice: ['ดื่มน้ำเปล่าสลับเมื่อต้องดื่ม', 'ไม่ดื่มแล้วขับ', 'รักษาระดับนี้ไว้'] },
        { min: 3, max: 7, level: 'moderate', label: 'ดื่มแบบเสี่ยง', summary: 'การดื่มของคุณเริ่มมีความเสี่ยงต่อสุขภาพ ลองตั้งเป้าลดปริมาณหรือความถี่ลง', advice: ['กำหนดวันงดดื่มในแต่ละสัปดาห์', 'ตั้งจำนวนดื่มสูงสุดก่อนเริ่มดื่ม', 'ปรึกษาสายด่วนเลิกเหล้า 1413 ได้'] },
        { min: 8, max: 12, level: 'severe', label: 'ความเสี่ยงสูง', summary: 'การดื่มของคุณอยู่ในระดับที่เสี่ยงสูงต่อสุขภาพกายและใจ ควรปรึกษาผู้เชี่ยวชาญ', advice: ['ปรึกษาแพทย์หรือสายด่วนเลิกเหล้า 1413', 'อย่าหยุดดื่มทันทีเองหากดื่มหนักทุกวัน ควรอยู่ในการดูแลของแพทย์', 'บอกคนใกล้ชิดให้ช่วยสนับสนุน'] }
      ]
    }
  },
  {
    id: 'digital',
    code: 'Digital',
    name: 'การติดเกมและหน้าจอ',
    category: 'life',
    icon: 'game',
    minutes: 2,
    status: 'draft',
    source: 'ฉบับคัดกรองโดยทีมพัฒนา',
    intro: 'สำรวจพฤติกรรมการเล่นเกมและใช้หน้าจอ ว่าเริ่มกระทบการนอน การเรียน การงาน หรือความสัมพันธ์หรือไม่',
    prompt: 'ในช่วง 1 เดือนที่ผ่านมา คุณเป็นแบบนี้บ่อยแค่ไหน',
    scale: freq4,
    items: [
      { text: 'ใช้เวลากับเกมหรือหน้าจอนานกว่าที่ตั้งใจไว้' },
      { text: 'หงุดหงิดหรือกระวนกระวายเมื่อไม่ได้เล่นหรือใช้งาน' },
      { text: 'เล่นหรือใช้หน้าจอจนนอนดึกหรือนอนไม่พอ' },
      { text: 'เล่นหรือใช้หน้าจอจนกระทบการเรียน งาน หรือความสัมพันธ์' },
      { text: 'พยายามลดเวลาเล่นแล้วแต่ทำไม่ได้' },
      { text: 'ใช้เกมหรือหน้าจอเพื่อหนีความเครียดหรือความรู้สึกไม่ดี' }
    ],
    direction: 'lower-better',
    bands: [
      { min: 0, max: 5, level: 'good', label: 'ความเสี่ยงต่ำ', summary: 'คุณใช้เกมและหน้าจออย่างสมดุล', advice: ['รักษาเวลาพักสายตาทุก 1 ชั่วโมง', 'งดหน้าจอ 30 นาทีก่อนนอน', 'มีกิจกรรมนอกจอที่ชอบ'] },
      { min: 6, max: 11, level: 'mild', label: 'เริ่มมีความเสี่ยง', summary: 'การใช้หน้าจอเริ่มกินเวลาส่วนอื่นของชีวิต ลองตั้งขอบเขตให้ชัดขึ้น', advice: ['ตั้งเวลาเล่นต่อวันและใช้ตัวจับเวลา', 'เก็บโทรศัพท์ไว้นอกห้องนอน', 'หากิจกรรมทางกายมาแทนบางช่วง'] },
      { min: 12, max: 18, level: 'severe', label: 'ความเสี่ยงสูง', summary: 'การเล่นเกมหรือใช้หน้าจอกระทบชีวิตประจำวันของคุณค่อนข้างมาก ควรได้รับคำแนะนำจากผู้เชี่ยวชาญ', advice: [HELP_ADVICE, 'ขอให้ครอบครัวช่วยวางกติกาการใช้งาน', 'สังเกตว่าเล่นเพื่อหนีความรู้สึกอะไรอยู่หรือไม่'] }
    ]
  },
  {
    id: 'memory',
    code: 'Memory',
    name: 'ความจำและสมาธิ',
    category: 'work',
    icon: 'spark',
    minutes: 2,
    status: 'draft',
    source: 'ฉบับคัดกรองโดยทีมพัฒนา',
    intro: 'สำรวจอาการหลงลืมและสมาธิในชีวิตประจำวัน ซึ่งมักสัมพันธ์กับความเครียด การนอน และความเหนื่อยล้า',
    prompt: 'ในช่วง 1 เดือนที่ผ่านมา คุณเป็นแบบนี้บ่อยแค่ไหน',
    scale: freq4,
    items: [
      { text: 'ลืมว่าวางของไว้ที่ไหน' },
      { text: 'ลืมนัดหมายหรือสิ่งที่ตั้งใจจะทำ' },
      { text: 'อ่านหรือฟังแล้วจับใจความยาก ต้องย้อนอ่านซ้ำ' },
      { text: 'วอกแวกง่าย ทำงานหนึ่งให้จบได้ยาก' },
      { text: 'นึกคำหรือชื่อคนที่คุ้นเคยไม่ออก' }
    ],
    direction: 'lower-better',
    bands: [
      { min: 0, max: 4, level: 'good', label: 'ปกติ', summary: 'ความจำและสมาธิของคุณอยู่ในเกณฑ์ปกติ', advice: ['นอนหลับให้เพียงพอ', 'ฝึกทำงานทีละอย่าง', 'ขยับร่างกายสม่ำเสมอ'] },
      { min: 5, max: 9, level: 'mild', label: 'ควรสังเกต', summary: 'มีอาการหลงลืมหรือสมาธิลดลงบ้าง มักดีขึ้นเมื่อพักผ่อนเพียงพอและความเครียดลดลง', advice: ['จดบันทึกหรือใช้ปฏิทินเตือน', 'แบ่งงานเป็นช่วงสั้นๆ แล้วพัก', 'ลดการใช้หน้าจอก่อนนอน'] },
      { min: 10, max: 15, level: 'moderate', label: 'ควรปรึกษาผู้เชี่ยวชาญ', summary: 'อาการหลงลืมหรือขาดสมาธิเกิดบ่อยจนอาจกระทบชีวิตประจำวัน ควรปรึกษาแพทย์เพื่อหาสาเหตุ', advice: ['ปรึกษาแพทย์เพื่อตรวจหาสาเหตุ', 'สังเกตการนอนและความเครียดช่วงนี้', 'ให้คนใกล้ชิดช่วยสังเกตอาการ'] }
    ]
  },
  {
    id: 'burnout',
    code: 'Burnout',
    name: 'ภาวะหมดไฟในการทำงาน',
    category: 'work',
    icon: 'battery',
    minutes: 2,
    status: 'draft',
    source: 'ฉบับคัดกรองโดยทีมพัฒนา',
    intro: 'สำรวจความเหนื่อยล้าทางอารมณ์ ความรู้สึกห่างเหินจากงาน และประสิทธิภาพในการทำงาน',
    prompt: 'ในช่วง 1 เดือนที่ผ่านมา คุณรู้สึกแบบนี้บ่อยแค่ไหน',
    scale: freq4,
    items: [
      { text: 'รู้สึกหมดแรงทางอารมณ์จากงาน' },
      { text: 'ตื่นมาแล้วรู้สึกเหนื่อยเมื่อคิดถึงงานที่ต้องทำ' },
      { text: 'รู้สึกเฉยชาหรือห่างเหินกับงานหรือคนที่ทำงานด้วย' },
      { text: 'รู้สึกว่างานที่ทำไม่มีความหมายหรือไม่มีคุณค่า' },
      { text: 'รู้สึกว่าประสิทธิภาพการทำงานของตัวเองลดลง' }
    ],
    direction: 'lower-better',
    bands: [
      { min: 0, max: 4, level: 'good', label: 'ไฟยังเต็ม', summary: 'คุณยังมีพลังและแรงจูงใจในการทำงานดี', advice: ['รักษาเวลาพักระหว่างวัน', 'แยกเวลางานกับเวลาส่วนตัว', 'ชื่นชมความสำเร็จเล็กๆ ของตัวเอง'] },
      { min: 5, max: 9, level: 'mild', label: 'เริ่มหมดไฟ', summary: 'มีสัญญาณของความเหนื่อยล้าจากงาน ลองเติมพลังก่อนที่ไฟจะมอด', advice: ['คุยกับหัวหน้าหรือทีมเรื่องภาระงาน', 'ใช้วันหยุดพักผ่อนจริงๆ', 'หากิจกรรมนอกงานที่เติมพลัง'] },
      { min: 10, max: 15, level: 'severe', label: 'หมดไฟสูง', summary: 'คุณกำลังเหนื่อยล้าจากงานอย่างมาก ซึ่งอาจกระทบสุขภาพกายและใจ ควรได้รับการช่วยเหลือ', advice: [HELP_ADVICE, 'ปรึกษาหัวหน้าหรือฝ่ายบุคคลเรื่องการปรับงาน', 'ให้ความสำคัญกับการพักฟื้นตัวเองก่อน'] }
    ]
  }
];

export function getAssessment(id: string): Assessment | undefined {
  return ASSESSMENTS.find((a) => a.id === id);
}

export function optionsFor(a: Assessment, index: number): Option[] {
  return a.items[index].options ?? a.scale;
}

function topValue(opts: Option[]): number {
  return Math.max(...opts.map((o) => o.value));
}

export function maxScore(a: Assessment): number {
  return a.items.reduce((sum, _item, i) => sum + topValue(optionsFor(a, i)), 0);
}

export function bandsFor(a: Assessment, sex?: Sex | null): Band[] {
  if (a.bandsBySex) return a.bandsBySex[sex ?? 'male'];
  return a.bands ?? [];
}

/** Returns an error message when the answers do not fit the assessment, else null. */
export function validateAnswers(a: Assessment, answers: unknown, sex?: unknown): string | null {
  if (!Array.isArray(answers) || answers.length !== a.items.length) return 'จำนวนคำตอบไม่ครบ';
  for (let i = 0; i < answers.length; i++) {
    if (!optionsFor(a, i).some((o) => o.value === answers[i])) return `คำตอบข้อ ${i + 1} ไม่ถูกต้อง`;
  }
  if (a.askSex && sex !== 'male' && sex !== 'female') return 'กรุณาระบุเพศ';
  return null;
}

export function scoreAssessment(a: Assessment, answers: number[], sex?: Sex | null): ScoreResult {
  const points = answers.map((v, i) => (a.items[i].reverse ? topValue(optionsFor(a, i)) - v : v));
  const score = points.reduce((s, v) => s + v, 0);
  const bands = bandsFor(a, sex);
  const band = bands.find((b) => score >= b.min && score <= b.max) ?? bands[bands.length - 1];
  const crisis = a.crisisItem !== undefined && answers[a.crisisItem] > 0;
  const domains = (a.domains ?? []).map((d) => {
    let s = 0;
    let m = 0;
    a.items.forEach((item, i) => {
      if (item.domain === d.id) {
        s += points[i];
        m += topValue(optionsFor(a, i));
      }
    });
    return { id: d.id, label: d.label, score: s, max: m };
  });
  return { score, max: maxScore(a), band, crisis, domains };
}

// ---------------------------------------------------------------------------
// Assessments added by administrators. They live in the database and are loaded into ASSESSMENTS at start-up (API)
// and page load (web), so the rest of the code treats them like the built-in ones. They are always marked as
// trial versions ("draft"): only the built-in, reviewed assessments are "standard".

export const CUSTOM_ICONS = ['smile', 'heart', 'bulb', 'shield', 'sprout', 'star', 'cloud', 'moon', 'body', 'chat', 'book', 'wave'];
export const LEVELS_ORDER: Level[] = ['good', 'mild', 'moderate', 'severe'];
const BUILTIN_IDS = new Set(ASSESSMENTS.map((a) => a.id));
export const isBuiltinId = (id: string) => BUILTIN_IDS.has(id);
const customIds = new Set<string>();

/** Replaces the administrator-defined assessments in the shared list (built-in ones are never touched). */
export function setCustomAssessments(list: Assessment[]): void {
  for (let i = ASSESSMENTS.length - 1; i >= 0; i--) if (customIds.has(ASSESSMENTS[i].id)) ASSESSMENTS.splice(i, 1);
  customIds.clear();
  for (const a of list) {
    if (BUILTIN_IDS.has(a.id)) continue;
    customIds.add(a.id);
    ASSESSMENTS.push(a);
  }
}
export const isCustomId = (id: string) => customIds.has(id);

const KEYS = ['id', 'code', 'name', 'category', 'icon', 'minutes', 'source', 'intro', 'prompt', 'scale', 'items', 'direction', 'bands'];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, min: number, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length >= min && s.length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(s) ? s : null;
};
const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

/**
 * Checks and normalises an assessment typed in by an administrator. Returns the assessment or a Thai error message.
 * The score bands must cover 0 .. maximum score with no gap and no overlap, so every possible score gets a result.
 */
export function validateCustomAssessment(input: unknown): { value: Assessment } | { error: string } {
  if (!isObj(input)) return { error: 'ข้อมูลไม่ถูกต้อง' };
  if (Object.keys(input).some((k) => !KEYS.includes(k))) return { error: 'มีข้อมูลที่ระบบไม่รู้จัก' };

  const id = typeof input.id === 'string' && /^[a-z][a-z0-9_]{2,31}$/.test(input.id) ? input.id : null;
  if (!id) return { error: 'รหัสระบบต้องเป็น a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร ยาว 3–32 ตัว' };
  const code = str(input.code, 2, 16); if (!code) return { error: 'รหัสย่อต้องยาว 2–16 ตัวอักษร' };
  const name = str(input.name, 2, 100); if (!name) return { error: 'ชื่อแบบประเมินต้องยาว 2–100 ตัวอักษร' };
  const source = str(input.source, 1, 100); if (!source) return { error: 'กรุณาระบุที่มาของแบบประเมิน' };
  const intro = str(input.intro, 1, 500); if (!intro) return { error: 'คำอธิบายต้องยาว 1–500 ตัวอักษร' };
  const prompt = str(input.prompt, 1, 200); if (!prompt) return { error: 'ข้อความนำคำถามต้องยาว 1–200 ตัวอักษร' };
  const category = CATEGORIES.find((c) => c.id === input.category)?.id; if (!category) return { error: 'หมวดหมู่ไม่ถูกต้อง' };
  const icon = typeof input.icon === 'string' && CUSTOM_ICONS.includes(input.icon) ? input.icon : null; if (!icon) return { error: 'ไอคอนไม่ถูกต้อง' };
  const minutes = int(input.minutes, 1, 60); if (minutes === null) return { error: 'เวลาโดยประมาณต้องเป็น 1–60 นาที' };
  const direction = input.direction === 'higher-better' || input.direction === 'lower-better' ? input.direction : null;
  if (!direction) return { error: 'ทิศทางของคะแนนไม่ถูกต้อง' };

  if (!Array.isArray(input.scale) || input.scale.length < 2 || input.scale.length > 7) return { error: 'ตัวเลือกคำตอบต้องมี 2–7 ตัว' };
  const scale: Option[] = [];
  for (const o of input.scale) {
    if (!isObj(o) || Object.keys(o).some((k) => k !== 'label' && k !== 'value')) return { error: 'ตัวเลือกคำตอบไม่ถูกต้อง' };
    const label = str(o.label, 1, 40); const value = int(o.value, 0, 10);
    if (!label || value === null) return { error: 'ตัวเลือกคำตอบต้องมีข้อความ 1–40 ตัวอักษร และคะแนน 0–10' };
    if (scale.some((x) => x.value === value)) return { error: 'คะแนนของตัวเลือกคำตอบต้องไม่ซ้ำกัน' };
    scale.push({ label, value });
  }

  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 60) return { error: 'ต้องมีข้อคำถาม 1–60 ข้อ' };
  const items: Item[] = [];
  for (const it of input.items) {
    if (!isObj(it) || Object.keys(it).some((k) => k !== 'text' && k !== 'reverse')) return { error: 'ข้อคำถามไม่ถูกต้อง' };
    const text = str(it.text, 1, 300);
    if (!text) return { error: 'ข้อคำถามต้องยาว 1–300 ตัวอักษร' };
    if (it.reverse !== undefined && typeof it.reverse !== 'boolean') return { error: 'ข้อคำถามไม่ถูกต้อง' };
    items.push(it.reverse ? { text, reverse: true } : { text });
  }
  const top = Math.max(...scale.map((o) => o.value));
  const max = items.length * top;

  if (!Array.isArray(input.bands) || input.bands.length < 2 || input.bands.length > 6) return { error: 'ต้องมีเกณฑ์แปลผล 2–6 ระดับ' };
  const bands: Band[] = [];
  let next = 0;
  for (const b of input.bands) {
    if (!isObj(b) || Object.keys(b).some((k) => !['min', 'max', 'level', 'label', 'summary', 'advice'].includes(k))) return { error: 'เกณฑ์แปลผลไม่ถูกต้อง' };
    const lo = int(b.min, 0, 600), hi = int(b.max, 0, 600);
    const level = LEVELS_ORDER.find((l) => l === b.level);
    const label = str(b.label, 1, 40), summary = str(b.summary, 1, 300);
    if (lo === null || hi === null || !level || !label || !summary) return { error: 'เกณฑ์แปลผลต้องมีช่วงคะแนน ระดับ ชื่อ และคำอธิบาย' };
    if (lo > hi) return { error: 'ช่วงคะแนนต่ำสุดต้องไม่เกินค่าสูงสุด' };
    if (lo !== next) return { error: next === 0 && lo !== 0 ? 'ช่วงคะแนนต้องเริ่มที่ 0' : `ช่วงคะแนนต้องต่อเนื่อง ไม่ซ้อนทับ และไม่เว้นช่อง (ขาดคะแนน ${next})` };
    next = hi + 1;
    const advice: string[] = [];
    if (b.advice !== undefined) {
      if (!Array.isArray(b.advice) || b.advice.length > 5) return { error: 'คำแนะนำต้องไม่เกิน 5 ข้อ' };
      for (const t of b.advice) { const s = str(t, 1, 200); if (!s) return { error: 'คำแนะนำต้องยาว 1–200 ตัวอักษร' }; advice.push(s); }
    }
    bands.push({ min: lo, max: hi, level, label, summary, advice });
  }
  if (next - 1 !== max) return { error: `ช่วงคะแนนต้องครอบคลุม 0 ถึง ${max} (คะแนนเต็มจากข้อและตัวเลือกที่กำหนด)` };

  return { value: { id, code, name, category, icon, minutes, status: 'draft', source, intro, prompt, scale, items, direction, bands } };
}
