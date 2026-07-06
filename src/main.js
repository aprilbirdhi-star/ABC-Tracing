import confetti from 'canvas-confetti';
import { alphabetData } from './letters.js';
import './style.css'; // Import styling to resolve unstyled layout issue!

// Application State
let state = {
  isUppercase: true,
  currentIndex: 0,
  activeStrokeIndex: 0,
  isDrawing: false,
  drawnPoints: [],
  completedStrokes: [], // Stores user's successfully drawn strokes to render them permanently
  brushColor: '#2563eb', // Default to Royal Blue for high-contrast on paper
  completedLetters: new Set(JSON.parse(localStorage.getItem('completedLetters') || '[]')),
  lettersList: []
};

// Canvas references
let canvas = null;
let ctx = null;
let canvasSize = 320; // default, will be updated dynamically

// Constants (77-year old elderly friendly settings)
const ACCURACY_THRESHOLD = 65; // High tolerance for touch precision
const POINT_INTERVAL = 2; // Smoother drawing line capture

// DOM elements
let currentLetterDisplay = null;
let btnPrev = null;
let btnNext = null;
let btnUppercase = null;
let btnLowercase = null;
let btnSpeak = null;
let btnUndo = null;
let btnReset = null;
let btnToggleGrid = null;
let gridModal = null;
let btnCloseModal = null;
let alphabetGrid = null;
let strokeProgressText = null;
let progressDotsContainer = null;
let firstTimeHint = null;
let canvasCard = null;
let btnSelectAndDraw = null; // Confirm button inside grid modal

// Grid soundboard temporary state
let tempSelectedIndex = 0;

// Korean Phonetic Dictionary for Alphabet (For elderly learners)
const letterKoreanPronunciation = {
  A: "에이", B: "비", C: "씨", D: "디", E: "이", F: "에프", G: "지", 
  H: "에이치", I: "아이", J: "제이", K: "케이", L: "엘", M: "엠", N: "엔", 
  O: "오", P: "피", Q: "큐", R: "알", S: "에스", T: "티", 
  U: "유", V: "브이", W: "더블유", X: "엑스", Y: "와이", Z: "지"
};

// Play a beautiful, warm music box/handbell major arpeggio chime (C5 - E5 - G5 - C6)
const playSuccessChime = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const audioCtx = new AudioContext();
    
    const playNote = (frequency, startTime, duration) => {
      const osc = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      
      osc.type = 'triangle'; // Warmer, softer sound than sine
      osc.frequency.setValueAtTime(frequency, startTime);
      
      // Beautiful smooth envelope
      gainNode.gain.setValueAtTime(0, startTime);
      gainNode.gain.linearRampToValueAtTime(0.18, startTime + 0.05); // quick fade in
      gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + duration); // smooth tail decay
      
      osc.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      
      osc.start(startTime);
      osc.stop(startTime + duration);
    };
    
    const now = audioCtx.currentTime;
    // Ascending arpeggio (C5 - E5 - G5 - C6) -> Sounds beautiful and rewarding
    playNote(523.25, now, 0.6);        // C5
    playNote(659.25, now + 0.08, 0.6); // E5
    playNote(783.99, now + 0.16, 0.7); // G5
    playNote(1046.50, now + 0.24, 0.9); // C6
  } catch (e) {
    console.error("Audio chime failed to play:", e);
  }
};

// Fallback: Play high-quality voice pronunciation using Google Translate TTS service
// (Works 100% of the time, even inside restricted WebViews like KakaoTalk/Naver where SpeechSynthesis is disabled)
const playOnlineTTS = (engText, korText) => {
  try {
    const engUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(engText)}`;
    const engAudio = new Audio(engUrl);
    
    if (korText) {
      const korUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ko&q=${encodeURIComponent(korText)}`;
      const korAudio = new Audio(korUrl);
      
      engAudio.play().then(() => {
        engAudio.onended = () => {
          korAudio.play().catch(e => console.log("Korean audio fallback error:", e));
        };
      }).catch(e => {
        console.warn("English audio fallback blocked/failed, playing Korean directly:", e);
        korAudio.play().catch(err => console.log("Audio failed:", err));
      });
    } else {
      engAudio.play().catch(e => console.log("English audio fallback error:", e));
    }
  } catch (e) {
    console.error("Online audio fallback failed:", e);
  }
};

// Speak English text (Alphabet names)
const speakEnglish = (text) => {
  let spokeSuccessful = false;
  if ('speechSynthesis' in window && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.8;
      utterance.volume = 1.0;
      
      const voices = window.speechSynthesis.getVoices();
      const englishVoice = voices.find(voice => voice.lang.startsWith('en-') && voice.name.includes('Google'));
      if (englishVoice) {
        utterance.voice = englishVoice;
      }
      
      window.speechSynthesis.speak(utterance);
      spokeSuccessful = true;
    } catch (e) {
      spokeSuccessful = false;
    }
  }
  
  if (!spokeSuccessful || window.speechSynthesis.getVoices().length === 0) {
    playOnlineTTS(text);
  }
};

// Speak English + Korean phonetic pronunciation sequentially (e.g., "A" -> "에이")
const speakAlphabetWithKorean = (letter) => {
  const upperLetter = letter.toUpperCase();
  const korPron = letterKoreanPronunciation[upperLetter] || "";
  
  let spokeSuccessful = false;
  
  if ('speechSynthesis' in window && window.speechSynthesis) {
    try {
      // Clear stuck queue so tapping quickly in the grid plays immediately
      window.speechSynthesis.cancel();
      
      const engUtterance = new SpeechSynthesisUtterance(letter);
      engUtterance.lang = 'en-US';
      engUtterance.rate = 0.75;
      engUtterance.volume = 1.0;
      
      const korUtterance = new SpeechSynthesisUtterance(korPron);
      korUtterance.lang = 'ko-KR';
      korUtterance.rate = 0.95;
      korUtterance.volume = 1.0;
      
      engUtterance.onend = () => {
        window.speechSynthesis.speak(korUtterance);
      };
      
      window.speechSynthesis.speak(engUtterance);
      spokeSuccessful = true;
    } catch (e) {
      console.warn("speechSynthesis error, playing online TTS fallback:", e);
      spokeSuccessful = false;
    }
  }
  
  // If WebSpeech is unsupported or failed, use the bulletproof Google TTS fallback
  if (!spokeSuccessful || window.speechSynthesis.getVoices().length === 0) {
    playOnlineTTS(letter, korPron);
  }
};

// Coordinate Converters (Normalized 100x100 to Canvas Pixels)
const toCanvasX = (normalizedX) => (normalizedX / 100) * canvasSize;
const toCanvasY = (normalizedY) => (normalizedY / 100) * canvasSize;

const getDistance = (p1, p2) => {
  return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
};

// Initialize App
window.addEventListener('DOMContentLoaded', () => {
  initDOMReferences();
  initEventListeners();
  updateLettersList();
  setupCanvas();
  loadLetter(0);
  
  // Show first-time hint and auto-dismiss after touch
  firstTimeHint.addEventListener('click', () => {
    firstTimeHint.style.opacity = 0;
    setTimeout(() => firstTimeHint.style.display = 'none', 500);
  });
});

function initDOMReferences() {
  canvas = document.getElementById('tracing-canvas');
  ctx = canvas.getContext('2d');
  
  currentLetterDisplay = document.getElementById('current-letter-display');
  btnPrev = document.getElementById('btn-prev');
  btnNext = document.getElementById('btn-next');
  btnUppercase = document.getElementById('btn-uppercase');
  btnLowercase = document.getElementById('btn-lowercase');
  btnSpeak = document.getElementById('btn-speak');
  btnUndo = document.getElementById('btn-undo');
  btnReset = document.getElementById('btn-reset');
  btnToggleGrid = document.getElementById('btn-toggle-grid');
  gridModal = document.getElementById('grid-modal');
  btnCloseModal = document.getElementById('btn-close-modal');
  alphabetGrid = document.getElementById('alphabet-grid');
  strokeProgressText = document.getElementById('stroke-progress-text');
  progressDotsContainer = document.getElementById('progress-dots');
  firstTimeHint = document.getElementById('first-time-hint');
  canvasCard = document.getElementById('canvas-card');
  btnSelectAndDraw = document.getElementById('btn-select-and-draw');
}

function initEventListeners() {
  // Navigation
  btnPrev.addEventListener('click', () => navigateLetter(-1));
  btnNext.addEventListener('click', () => navigateLetter(1));
  
  // Case Toggles
  btnUppercase.addEventListener('click', () => setCaseMode(true));
  btnLowercase.addEventListener('click', () => setCaseMode(false));
  
  // Controls
  btnSpeak.addEventListener('click', () => {
    const key = state.lettersList[state.currentIndex];
    speakAlphabetWithKorean(key); // Speaks English + Korean (e.g. "A, 에이")
  });
  
  btnReset.addEventListener('click', resetCurrentLetter);
  btnUndo.addEventListener('click', undoLastStroke);
  
  // Modal Letter Grid
  btnToggleGrid.addEventListener('click', openGridModal);
  btnCloseModal.addEventListener('click', closeGridModal);
  gridModal.addEventListener('click', (e) => {
    if (e.target === gridModal) closeGridModal();
  });
  
  btnSelectAndDraw.addEventListener('click', () => {
    loadLetter(tempSelectedIndex);
    closeGridModal();
  });
  
  // Color Swatches
  document.querySelectorAll('.color-swatch').forEach(swatch => {
    swatch.addEventListener('click', (e) => {
      document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
      e.target.classList.add('active');
      state.brushColor = e.target.getAttribute('data-color');
      
      // Update glow style
      document.documentElement.style.setProperty('--primary-cyan', state.brushColor);
      document.documentElement.style.setProperty('--primary-cyan-glow', state.brushColor + '80');
      
      redrawCanvas();
    });
  });

  // Canvas Event Listeners (Pointers handle stylus, touch, mouse)
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  
  // Handle resize
  window.addEventListener('resize', setupCanvas);
}

function setupCanvas() {
  // Size the canvas dynamically to fit exactly inside the parent card container without overflow
  const rect = canvasCard.getBoundingClientRect();
  const side = Math.floor(Math.min(rect.width, rect.height) - 16);
  canvasSize = Math.max(side, 260); // Set minimum fallback size
  
  canvas.style.width = `${canvasSize}px`;
  canvas.style.height = `${canvasSize}px`;
  
  // Adjust canvas inner dimensions for Retina/High-DPI displays
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvasSize * dpr;
  canvas.height = canvasSize * dpr;
  ctx.scale(dpr, dpr);
  
  redrawCanvas();
}

function updateLettersList() {
  // Gather lowercase vs uppercase keys
  const keys = Object.keys(alphabetData);
  if (state.isUppercase) {
    state.lettersList = keys.filter(k => k === k.toUpperCase());
  } else {
    state.lettersList = keys.filter(k => k === k.toLowerCase());
  }
}

function setCaseMode(isUpper) {
  if (state.isUppercase === isUpper) return;
  state.isUppercase = isUpper;
  
  btnUppercase.classList.toggle('active', isUpper);
  btnLowercase.classList.toggle('active', !isUpper);
  
  updateLettersList();
  loadLetter(0); // Go to 'A' or 'a'
}

function loadLetter(index) {
  state.currentIndex = (index + state.lettersList.length) % state.lettersList.length;
  state.activeStrokeIndex = 0;
  state.isDrawing = false;
  state.drawnPoints = [];
  state.completedStrokes = [];
  
  const currentKey = state.lettersList[state.currentIndex];
  currentLetterDisplay.textContent = currentKey;
  
  // Play English + Korean pronunciation (e.g. "A, 에이")
  speakAlphabetWithKorean(currentKey);
  
  updateProgressUI();
  redrawCanvas();
}

function navigateLetter(direction) {
  loadLetter(state.currentIndex + direction);
}

function updateProgressUI() {
  const currentKey = state.lettersList[state.currentIndex];
  const letterInfo = alphabetData[currentKey];
  const totalStrokes = letterInfo.strokes.length;
  
  // Progress text
  if (state.activeStrokeIndex < totalStrokes) {
    strokeProgressText.textContent = `획 ${state.activeStrokeIndex + 1} / ${totalStrokes} 그리기`;
  } else {
    strokeProgressText.textContent = `참 잘했어요! ✨`;
  }
  
  // Progress dots
  progressDotsContainer.innerHTML = '';
  for (let i = 0; i < totalStrokes; i++) {
    const dot = document.createElement('div');
    dot.className = 'dot';
    if (i < state.activeStrokeIndex) {
      dot.classList.add('completed');
    } else if (i === state.activeStrokeIndex) {
      dot.classList.add('active');
    }
    progressDotsContainer.appendChild(dot);
  }
}

function resetCurrentLetter() {
  state.activeStrokeIndex = 0;
  state.drawnPoints = [];
  state.completedStrokes = [];
  state.isDrawing = false;
  updateProgressUI();
  redrawCanvas();
}

function undoLastStroke() {
  if (state.activeStrokeIndex > 0) {
    state.activeStrokeIndex--;
    state.completedStrokes.pop();
    state.drawnPoints = [];
    state.isDrawing = false;
    updateProgressUI();
    redrawCanvas();
  }
}

// Rendering Logic
function redrawCanvas() {
  if (!ctx) return;
  
  // Clear the board
  ctx.clearRect(0, 0, canvasSize, canvasSize);
  
  // 1. Draw educational grid lines (dashed notebook lines)
  drawBackgroundGrid();
  
  const currentKey = state.lettersList[state.currentIndex];
  const letterInfo = alphabetData[currentKey];
  if (!letterInfo) return;
  
  // 2. Draw standard background letter shape (faint font)
  drawLetterBackground(letterInfo);
  
  // 3. Draw Completed Strokes
  drawCompletedStrokes();
  
  // 4. Draw Tracing Guide (for the active stroke)
  if (state.activeStrokeIndex < letterInfo.strokes.length) {
    drawActiveStrokeGuide(letterInfo.strokes[state.activeStrokeIndex]);
  }
  
  // 5. Draw active drawing path in real-time
  if (state.isDrawing && state.drawnPoints.length > 0) {
    drawUserPath();
  }
}

function drawBackgroundGrid() {
  ctx.save();
  ctx.lineWidth = 2.0; // Thicker lines for better visibility
  
  // 1. Draw Vertical Pink/Red Margin Line (Left side)
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)'; // Rose/Red margin
  ctx.moveTo(canvasSize * 0.12, 0);
  ctx.lineTo(canvasSize * 0.12, canvasSize);
  ctx.stroke();
  
  // 2. Draw 4 Horizontal English Notebook lines
  const lineYCoords = [0.15, 0.38, 0.62, 0.85];
  
  // Line 1: Top line (pink/red solid)
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.6)';
  ctx.moveTo(0, canvasSize * lineYCoords[0]);
  ctx.lineTo(canvasSize, canvasSize * lineYCoords[0]);
  ctx.stroke();
  
  // Line 2: Upper-middle line (blue dashed)
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)'; // Soft blue
  ctx.setLineDash([8, 6]);
  ctx.moveTo(0, canvasSize * lineYCoords[1]);
  ctx.lineTo(canvasSize, canvasSize * lineYCoords[1]);
  ctx.stroke();
  
  // Line 3: Lower-middle line (blue dashed)
  ctx.beginPath();
  ctx.moveTo(0, canvasSize * lineYCoords[2]);
  ctx.lineTo(canvasSize, canvasSize * lineYCoords[2]);
  ctx.stroke();
  ctx.setLineDash([]); // clear dash
  
  // Line 4: Bottom line (blue solid - baseline)
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.7)'; // Deep blue baseline
  ctx.lineWidth = 3.0; // Extra thick baseline
  ctx.moveTo(0, canvasSize * lineYCoords[3]);
  ctx.lineTo(canvasSize, canvasSize * lineYCoords[3]);
  ctx.stroke();
  
  ctx.restore();
}

function drawLetterBackground(letterInfo) {
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)'; // Soft pencil grey
  ctx.lineWidth = 18; // Thicker for elder accessibility
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  letterInfo.strokes.forEach(stroke => {
    if (stroke.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(toCanvasX(stroke[0].x), toCanvasY(stroke[0].y));
    for (let i = 1; i < stroke.length; i++) {
      ctx.lineTo(toCanvasX(stroke[i].x), toCanvasY(stroke[i].y));
    }
    ctx.stroke();
  });
  
  ctx.restore();
}

function drawCompletedStrokes() {
  ctx.save();
  ctx.strokeStyle = state.brushColor;
  ctx.lineWidth = 22; // Much thicker brush line for elder accessibility
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  // Draw glowing completed strokes
  ctx.shadowBlur = 4;
  ctx.shadowColor = state.brushColor;
  
  state.completedStrokes.forEach(strokePoints => {
    if (strokePoints.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(strokePoints[0].x, strokePoints[0].y);
    for (let i = 1; i < strokePoints.length; i++) {
      ctx.lineTo(strokePoints[i].x, strokePoints[i].y);
    }
    ctx.stroke();
  });
  
  ctx.restore();
}

function drawActiveStrokeGuide(strokeCoords) {
  if (strokeCoords.length < 2) return;
  
  ctx.save();
  
  // Draw the dotted trajectory guide (darker and thicker for better visibility)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([4, 12]);
  
  ctx.beginPath();
  ctx.moveTo(toCanvasX(strokeCoords[0].x), toCanvasY(strokeCoords[0].y));
  for (let i = 1; i < strokeCoords.length; i++) {
    ctx.lineTo(toCanvasX(strokeCoords[i].x), toCanvasY(strokeCoords[i].y));
  }
  ctx.stroke();
  ctx.setLineDash([]); // Reset dash
  
  // Draw directional arrow on the guide line
  drawGuideArrows(strokeCoords);

  // Draw Pulsing Start Dot (Larger, highly visible green dot)
  const startX = toCanvasX(strokeCoords[0].x);
  const startY = toCanvasY(strokeCoords[0].y);
  
  const pulse = 16 + Math.sin(Date.now() / 150) * 4; // Bigger pulse
  ctx.beginPath();
  ctx.arc(startX, startY, pulse, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.25)'; // Emerald pulse
  ctx.fill();
  
  ctx.beginPath();
  ctx.arc(startX, startY, 11, 0, Math.PI * 2); // Bigger core
  ctx.fillStyle = '#10b981'; // Emerald solid core
  ctx.shadowBlur = 8;
  ctx.shadowColor = '#10b981';
  ctx.fill();
  
  ctx.restore();
  
  // Continuously request animation frames to animate pulsing dot
  if (state.activeStrokeIndex < alphabetData[state.lettersList[state.currentIndex]].strokes.length) {
    requestAnimationFrame(redrawCanvas);
  }
}

function drawGuideArrows(strokeCoords) {
  // Draw arrow at the middle of the stroke segments (larger for easy reading)
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'; // Higher contrast
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.lineWidth = 4.0; // Thicker arrow outline
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  for (let i = 0; i < strokeCoords.length - 1; i++) {
    const p1 = { x: toCanvasX(strokeCoords[i].x), y: toCanvasY(strokeCoords[i].y) };
    const p2 = { x: toCanvasX(strokeCoords[i + 1].x), y: toCanvasY(strokeCoords[i + 1].y) };
    
    // Draw an arrow in the center of this segment
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    
    ctx.save();
    ctx.translate(midX, midY);
    ctx.rotate(angle);
    
    // Draw larger arrowhead pointing right
    ctx.beginPath();
    ctx.moveTo(-10, -7);
    ctx.lineTo(4, 0);
    ctx.lineTo(-10, 7);
    ctx.stroke();
    
    ctx.restore();
  }
  
  ctx.restore();
}

function drawUserPath() {
  ctx.save();
  ctx.strokeStyle = state.brushColor;
  ctx.lineWidth = 22; // Thicker line
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  ctx.shadowBlur = 4;
  ctx.shadowColor = state.brushColor;
  
  ctx.beginPath();
  ctx.moveTo(state.drawnPoints[0].x, state.drawnPoints[0].y);
  for (let i = 1; i < state.drawnPoints.length; i++) {
    ctx.lineTo(state.drawnPoints[i].x, state.drawnPoints[i].y);
  }
  ctx.stroke();
  
  ctx.restore();
}

// Touch & Draw Mechanics
function handlePointerDown(e) {
  e.preventDefault();
  canvas.releasePointerCapture(e.pointerId); // Prevent stuck touch
  
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  const currentKey = state.lettersList[state.currentIndex];
  const letterInfo = alphabetData[currentKey];
  
  // Check if tracing is already completed
  if (state.activeStrokeIndex >= letterInfo.strokes.length) return;
  
  const targetStroke = letterInfo.strokes[state.activeStrokeIndex];
  const strokeStart = {
    x: toCanvasX(targetStroke[0].x),
    y: toCanvasY(targetStroke[0].y)
  };
  
  // Verify user starts drawing close to the starting guide point
  const distance = getDistance({ x, y }, strokeStart);
  if (distance < ACCURACY_THRESHOLD) {
    state.isDrawing = true;
    state.drawnPoints = [{ x, y }];
    canvasCard.classList.add('active-drawing');
    
    // Hide tutorial hint if active
    if (firstTimeHint.style.display !== 'none') {
      firstTimeHint.style.opacity = 0;
      setTimeout(() => firstTimeHint.style.display = 'none', 300);
    }
  } else {
    // Pulse/shake visual indicator or trigger brief alert if they touch elsewhere
    triggerStartPointHint();
  }
}

function handlePointerMove(e) {
  if (!state.isDrawing) return;
  e.preventDefault();
  
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  const lastPoint = state.drawnPoints[state.drawnPoints.length - 1];
  const dist = getDistance({ x, y }, lastPoint);
  
  // Keep drawing points smooth but light
  if (dist > POINT_INTERVAL) {
    state.drawnPoints.push({ x, y });
    redrawCanvas();
  }
}

function handlePointerUp(e) {
  if (!state.isDrawing) return;
  state.isDrawing = false;
  canvasCard.classList.remove('active-drawing');
  
  // Check if stroke matches guide
  const currentKey = state.lettersList[state.currentIndex];
  const letterInfo = alphabetData[currentKey];
  const targetStroke = letterInfo.strokes[state.activeStrokeIndex];
  
  if (validateStroke(state.drawnPoints, targetStroke)) {
    // Stroke Successful!
    state.completedStrokes.push([...state.drawnPoints]);
    state.activeStrokeIndex++;
    
    // Check if letter complete
    if (state.activeStrokeIndex === letterInfo.strokes.length) {
      handleLetterSuccess();
    } else {
      updateProgressUI();
    }
  } else {
    // Failed: Clear current drawing points to try again
    triggerStrokeFail();
  }
  
  state.drawnPoints = [];
  redrawCanvas();
}

function handlePointerCancel() {
  state.isDrawing = false;
  state.drawnPoints = [];
  canvasCard.classList.remove('active-drawing');
  redrawCanvas();
}

function triggerStartPointHint() {
  // Flash canvas border red slightly or pulse start point
  canvasCard.style.borderColor = 'rgba(239, 68, 68, 0.4)';
  setTimeout(() => {
    canvasCard.style.borderColor = '';
  }, 250);
}

function triggerStrokeFail() {
  // Flash canvas card border red to notify stroke failed
  canvasCard.style.borderColor = 'rgba(239, 68, 68, 0.5)';
  canvasCard.style.transform = 'translateX(-5px)';
  
  setTimeout(() => {
    canvasCard.style.transform = 'translateX(5px)';
  }, 75);
  setTimeout(() => {
    canvasCard.style.transform = 'translateX(-3px)';
  }, 150);
  setTimeout(() => {
    canvasCard.style.transform = '';
    canvasCard.style.borderColor = '';
  }, 225);
}

// Tracing Verification Algorithm
function validateStroke(userPoints, guideCoords) {
  if (userPoints.length < 2) return false;
  
  const startGuide = { x: toCanvasX(guideCoords[0].x), y: toCanvasY(guideCoords[0].y) };
  const endGuide = { x: toCanvasX(guideCoords[guideCoords.length - 1].x), y: toCanvasY(guideCoords[guideCoords.length - 1].y) };
  
  const userStart = userPoints[0];
  const userEnd = userPoints[userPoints.length - 1];
  
  // 1. Verify start and end points are close enough
  if (getDistance(userStart, startGuide) > ACCURACY_THRESHOLD) return false;
  if (getDistance(userEnd, endGuide) > ACCURACY_THRESHOLD) return false;
  
  // 2. Verify trace path consistency:
  // For each coordinate in the guide path, check if the user had at least one point nearby.
  // This verifies the user didn't just cheat by tapping or cutting straight lines.
  const guideCanvasPoints = guideCoords.map(gc => ({ x: toCanvasX(gc.x), y: toCanvasY(gc.y) }));
  
  // Sample 3 points along the guide path to verify coverage (start, mid, end)
  const checkpoints = [
    guideCanvasPoints[0],
    guideCanvasPoints[Math.floor(guideCanvasPoints.length / 2)],
    guideCanvasPoints[guideCanvasPoints.length - 1]
  ];
  
  for (const checkpoint of checkpoints) {
    let pointFoundNearby = false;
    for (const up of userPoints) {
      if (getDistance(up, checkpoint) < ACCURACY_THRESHOLD + 15) {
        pointFoundNearby = true;
        break;
      }
    }
    if (!pointFoundNearby) return false; // Tracing was too far from the path
  }
  
  return true;
}

function handleLetterSuccess() {
  updateProgressUI();
  
  // Add letter to completed set
  const currentKey = state.lettersList[state.currentIndex];
  state.completedLetters.add(currentKey);
  localStorage.setItem('completedLetters', JSON.stringify(Array.from(state.completedLetters)));
  
  // Success Glow and Confetti!
  canvasCard.classList.add('success-glow');
  
  confetti({
    particleCount: 80,
    spread: 60,
    origin: { y: 0.6 },
    colors: [state.brushColor, '#ffffff', '#4ade80', '#fbbf24']
  });
  
  // 1. Play the gorgeous synthetic music box arpeggio immediately!
  playSuccessChime();
  
  // 2. Play English letter name, then Korean phonetic + "참 잘했어요!" sequentially
  let spokeSuccessful = false;
  
  if ('speechSynthesis' in window && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
      const engUtterance = new SpeechSynthesisUtterance(currentKey);
      engUtterance.lang = 'en-US';
      engUtterance.rate = 0.75;
      
      const upperKey = currentKey.toUpperCase();
      const korPron = letterKoreanPronunciation[upperKey] || "";
      
      // Combine phonetic name + reward in Korean
      const korUtterance = new SpeechSynthesisUtterance(`${korPron}! 참 잘했어요!`);
      korUtterance.lang = 'ko-KR';
      korUtterance.rate = 0.9;
      
      engUtterance.onend = () => {
        window.speechSynthesis.speak(korUtterance);
      };
      
      window.speechSynthesis.speak(engUtterance);
      spokeSuccessful = true;
    } catch (e) {
      spokeSuccessful = false;
    }
  }
  
  if (!spokeSuccessful || window.speechSynthesis.getVoices().length === 0) {
    const upperKey = currentKey.toUpperCase();
    const korPron = letterKoreanPronunciation[upperKey] || "";
    playOnlineTTS(currentKey, `${korPron}! 참 잘했어요!`);
  }
  
  // Wait and load next letter automatically (slightly longer to allow sound arpeggio + speech)
  setTimeout(() => {
    canvasCard.classList.remove('success-glow');
    navigateLetter(1);
  }, 2400);
}

// Letter Selection Grid Overlay
function openGridModal() {
  gridModal.classList.add('show');
  tempSelectedIndex = state.currentIndex; // Initialize temp selection
  renderAlphabetGrid();
}

function closeGridModal() {
  gridModal.classList.remove('show');
}

function renderAlphabetGrid() {
  alphabetGrid.innerHTML = '';
  
  state.lettersList.forEach((letter, index) => {
    const item = document.createElement('div');
    item.className = 'grid-item';
    
    // Highlight if completed
    if (state.completedLetters.has(letter)) {
      item.classList.add('completed');
    }
    
    // Highlight active selection
    if (index === tempSelectedIndex) {
      item.classList.add('active-selection');
    }
    
    item.textContent = letter;
    item.addEventListener('click', () => {
      // 1. Set temporary index
      tempSelectedIndex = index;
      
      // 2. Update visual selections in the grid
      document.querySelectorAll('.grid-item').forEach(el => el.classList.remove('active-selection'));
      item.classList.add('active-selection');
      
      // 3. Play pronunciation (English + Korean) immediately for soundboard practice
      speakAlphabetWithKorean(letter);
    });
    
    alphabetGrid.appendChild(item);
  });
}
