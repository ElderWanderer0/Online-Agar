const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

const MAP_SIZE = 8000;
let gameState = { players: {}, foods: [], viruses: [], ejectedMass: [] };

function getRadius(mass) { return 6 * Math.sqrt(mass); }
function getRandomColor() { return `hsl(${Math.floor(Math.random() * 360)}, 80%, 60%)`; }

function createFood() {
    gameState.foods.push({ id: Math.random(), x: Math.random() * MAP_SIZE, y: Math.random() * MAP_SIZE, mass: Math.random() * 3 + 1, r: getRadius(2.5), color: getRandomColor() });
}
function createVirus(x, y, vx = 0, vy = 0) {
    gameState.viruses.push({ id: Math.random(), x: x, y: y, vx: vx, vy: vy, mass: 100, visualMass: 100, r: getRadius(100), vr: getRadius(100), fedCount: 0 });
}

for(let i=0; i<1500; i++) createFood(); 
for(let i=0; i<80; i++) createVirus(Math.random() * MAP_SIZE, Math.random() * MAP_SIZE);

const botNames = ["Faker", "Ninja", "S1mple", "Bot Burak", "Alpha", "Beta", "Gamma", "Zeus", "Apollo", "Ares", "Hades", "Poseidon", "Athena", "Titan", "Ghost"];
for(let i=0; i<15; i++) {
    let botId = 'bot_' + i;
    gameState.players[botId] = { 
        id: botId, name: botNames[i], color: getRandomColor(), score: 20, isBot: true, targetX: Math.random() * MAP_SIZE, targetY: Math.random() * MAP_SIZE, 
        targetTimer: Math.floor(Math.random() * 15), 
        cells: [{ x: Math.random() * MAP_SIZE, y: Math.random() * MAP_SIZE, mass: 30, visualMass: 30, r: getRadius(30), vr: getRadius(30), vx: 0, vy: 0, lastMerge: Date.now() }] 
    };
}

io.on('connection', (socket) => {
    socket.on('ping', (clientTime) => { socket.emit('pong', clientTime); });

    socket.on('joinGame', (nickname) => {
        gameState.players[socket.id] = {
            id: socket.id, name: nickname || "An unnamed cell", color: getRandomColor(), score: 20, isBot: false, targetX: MAP_SIZE/2, targetY: MAP_SIZE/2,
            cells: [{ x: Math.random() * MAP_SIZE, y: Math.random() * MAP_SIZE, mass: 20, visualMass: 20, r: getRadius(20), vr: getRadius(20), vx: 0, vy: 0, lastMerge: Date.now() }]
        };
    });

    socket.on('input', (data) => {
        if (gameState.players[socket.id]) {
            gameState.players[socket.id].targetX = data.x;
            gameState.players[socket.id].targetY = data.y;
        }
    });

    socket.on('action', (data) => {
        let p = gameState.players[socket.id];
        if (!p || p.cells.length === 0) return;

        let type = data.type;
        let tX = data.x !== undefined ? data.x : p.targetX;
        let tY = data.y !== undefined ? data.y : p.targetY;

        if (type === 'feed') {
            p.cells.forEach(cell => {
                if (cell.mass > 25) {
                    cell.mass -= 18; cell.r = getRadius(cell.mass);
                    const dx = tX - cell.x; const dy = tY - cell.y;
                    const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.15;
                    
                    gameState.ejectedMass.push({
                        id: Math.random(), 
                        x: cell.x + Math.cos(angle) * (cell.r + 5), y: cell.y + Math.sin(angle) * (cell.r + 5),
                        vx: Math.cos(angle) * 32, vy: Math.sin(angle) * 32, 
                        mass: 14, r: getRadius(14), color: p.color
                    });
                }
            });
        }
        else if (type === 'split') {
            // Büyük kütleler önce bölünür (Tricksplit mantığı)
            let cellsToSplit = [...p.cells].sort((a, b) => b.mass - a.mass);

            cellsToSplit.forEach(cell => {
                if (cell.mass > 35 && p.cells.length < 16) {
                    cell.mass /= 2; 
                    cell.r = getRadius(cell.mass);
                    cell.visualMass = cell.mass;
                    
                    const dx = tX - cell.x; const dy = tY - cell.y;
                    let angle = Math.atan2(dy, dx);
                    if (dx === 0 && dy === 0) angle = 0;
                    
                    // Agar.io'daki kısa ve tok fırlatma hızı
                    let boost = 55; 
                    
                    p.cells.push({ 
                        // Parça tamamen uçtan değil, hafif iç içe (yarıçapın %20'si kadar ileriden) doğar.
                        // Bu, aşırı saçılmayı engeller ve kontrollü gitmesini sağlar.
                        x: cell.x + Math.cos(angle) * (cell.r * 0.2), 
                        y: cell.y + Math.sin(angle) * (cell.r * 0.2), 
                        mass: cell.mass, 
                        visualMass: cell.mass, 
                        r: getRadius(cell.mass), 
                        vr: getRadius(cell.mass), 
                        vx: Math.cos(angle) * boost, 
                        vy: Math.sin(angle) * boost, 
                        lastMerge: Date.now() 
                    });
                    cell.lastMerge = Date.now();
                }
            });
        }
    });

    socket.on('disconnect', () => { delete gameState.players[socket.id]; });
});

// ANA FİZİK DÖNGÜSÜ
setInterval(() => {
    for (let i = gameState.ejectedMass.length - 1; i >= 0; i--) {
        let em = gameState.ejectedMass[i];
        em.x += em.vx; em.y += em.vy; em.vx *= 0.94; em.vy *= 0.94; 
        em.x = Math.max(em.r, Math.min(MAP_SIZE - em.r, em.x)); em.y = Math.max(em.r, Math.min(MAP_SIZE - em.r, em.y));
        
        let hitVirus = false;
        for (let v = 0; v < gameState.viruses.length; v++) {
            let vir = gameState.viruses[v];
            let dx = em.x - vir.x; let dy = em.y - vir.y;
            if (dx*dx + dy*dy < vir.r*vir.r) {
                vir.mass += em.mass; vir.r = getRadius(vir.mass); vir.fedCount++; hitVirus = true;
                if (vir.fedCount >= 7) {
                    vir.mass = 100; vir.r = getRadius(100); vir.fedCount = 0;
                    let speed = Math.sqrt(em.vx*em.vx + em.vy*em.vy);
                    let dirX = speed > 0 ? em.vx / speed : 1; let dirY = speed > 0 ? em.vy / speed : 0;
                    createVirus(vir.x + dirX * 50, vir.y + dirY * 50, dirX * 30, dirY * 30);
                }
                break;
            }
        }
        if (hitVirus) gameState.ejectedMass.splice(i, 1);
    }

    gameState.viruses.forEach(vir => {
        vir.x += vir.vx; vir.y += vir.vy; vir.vx *= 0.92; vir.vy *= 0.92;
        vir.visualMass += (vir.mass - vir.visualMass) * 0.1; vir.vr = getRadius(vir.visualMass);
        vir.x = Math.max(vir.r, Math.min(MAP_SIZE - vir.r, vir.x)); vir.y = Math.max(vir.r, Math.min(MAP_SIZE - vir.r, vir.y));
    });

    for (let id in gameState.players) {
        let p = gameState.players[id];
        let pMass = 0;

        if (p.isBot && p.cells.length > 0) {
            p.targetTimer--;
            if (p.targetTimer <= 0) {
                p.targetTimer = 15; 
                let head = p.cells[0]; 
                let threat = null; let prey = null; let minD = Infinity;
                let bestW = null; let minWD = Infinity; // Yerdeki W'leri taramak için

                // 1. Oyuncuları Tarama
                for (let oId in gameState.players) {
                    if (oId === id) continue;
                    let oP = gameState.players[oId];
                    for (let c of oP.cells) {
                        let dx = head.x - c.x; let dy = head.y - c.y;
                        let distSq = dx*dx + dy*dy;
                        if (distSq < 1000000) { // Görüş mesafesi 1000 birim
                            if (c.mass > head.mass * 1.25) { 
                                threat = c; break; 
                            } else if (head.mass > c.mass * 1.25 && distSq < minD) {
                                prey = c; minD = distSq; 
                            }
                        }
                    }
                }

                // 2. Yerdeki W Kütlelerini Tarama (Sadece Tehdit Yoksa)
                if (!threat && !prey) {
                    for (let w of gameState.ejectedMass) {
                        let dx = head.x - w.x; let dy = head.y - w.y;
                        let distSq = dx*dx + dy*dy;
                        if (distSq < 1000000 && distSq < minWD) { 
                            bestW = w; minWD = distSq;
                        }
                    }
                }

                // 3. Karar Mekanizması
                if (threat) {
                    // Kaçış
                    p.targetX = head.x + (head.x - threat.x);
                    p.targetY = head.y + (head.y - threat.y);
                } else if (prey) {
                    // Avlanma
                    p.targetX = prey.x; p.targetY = prey.y;
                    
                    // YENİ BOT YETENEĞİ: AKILLI BÖLÜNME (SPLIT)
                    // Eğer avından en az 2.5 kat büyükse ve hücre sayısı 16'dan azsa %20 ihtimalle üstüne split atar!
                    if (p.cells.length < 16 && head.mass > prey.mass * 2.5 && Math.random() < 0.20) {
                        let cellsToSplit = [...p.cells];
                        cellsToSplit.forEach(cell => {
                            if (cell.mass > 35 && p.cells.length < 16) {
                                cell.mass /= 2; cell.r = getRadius(cell.mass);
                                let angle = Math.atan2(prey.y - cell.y, prey.x - cell.x);
                                p.cells.push({ 
                                    x: cell.x + Math.cos(angle) * 5, y: cell.y + Math.sin(angle) * 5, 
                                    mass: cell.mass, visualMass: cell.mass, r: getRadius(cell.mass), vr: getRadius(cell.mass), 
                                    vx: Math.cos(angle) * 45, vy: Math.sin(angle) * 45, 
                                    lastMerge: Date.now() 
                                });
                                cell.lastMerge = Date.now();
                            }
                        });
                    }
                } else if (bestW) {
                    // YENİ BOT YETENEĞİ: W TOPLAMA
                    p.targetX = bestW.x; p.targetY = bestW.y;
                } else {
                    // Normal yem arama
                    let bFood = null; let bDist = Infinity;
                    for (let k = 0; k < Math.min(100, gameState.foods.length); k++) {
                        let f = gameState.foods[k];
                        let dx = head.x - f.x; let dy = head.y - f.y;
                        let fd = dx*dx + dy*dy;
                        if (fd < bDist) { bDist = fd; bFood = f; }
                    }
                    if (bFood) { p.targetX = bFood.x; p.targetY = bFood.y; }
                }

                p.targetX = Math.max(0, Math.min(MAP_SIZE, p.targetX));
                p.targetY = Math.max(0, Math.min(MAP_SIZE, p.targetY));
            }
        }

        for (let i = 0; i < p.cells.length; i++) {
            let cell = p.cells[i];
            pMass += cell.mass;
            
            if (cell.mass > 20) {
                if (!cell.lastDecay) cell.lastDecay = Date.now();
                let decayInterval = 4000 / (1 + (cell.mass / 300));
                if (Date.now() - cell.lastDecay > decayInterval) {
                    cell.mass -= Math.max(1, Math.random() * 4); cell.r = getRadius(cell.mass); cell.lastDecay = Date.now();
                }
            }
            cell.visualMass += (cell.mass - cell.visualMass) * 0.1; cell.vr = getRadius(cell.visualMass);

            const dx = p.targetX - cell.x; const dy = p.targetY - cell.y;
            const dist = Math.hypot(dx, dy);
            const speed = 70 * Math.pow(cell.mass, -0.15); 
            
            if (dist > 10) { 
                cell.x += (dx / dist) * speed * 0.1; 
                cell.y += (dy / dist) * speed * 0.1; 
            }

            cell.x += cell.vx; cell.y += cell.vy; 
            cell.vx *= 0.91; cell.vy *= 0.91;
            cell.x = Math.max(cell.r, Math.min(MAP_SIZE - cell.r, cell.x)); cell.y = Math.max(cell.r, Math.min(MAP_SIZE - cell.r, cell.y));

            for (let j = i + 1; j < p.cells.length; j++) {
                let c2 = p.cells[j];
                let d2x = cell.x - c2.x; let d2y = cell.y - c2.y;
                let d2 = Math.hypot(d2x, d2y);
                if (d2 === 0) { d2 = 1; d2x = 1; d2y = 0; }
                let combinedRadius = cell.r + c2.r;
                
                if (d2 < combinedRadius) {
                    if (Date.now() - cell.lastMerge > 15000 && Date.now() - c2.lastMerge > 15000) {
                        let mergeSpeed = 0.04; 
                        let massRatio1 = c2.mass / (cell.mass + c2.mass); let massRatio2 = cell.mass / (cell.mass + c2.mass);
                        cell.x -= d2x * mergeSpeed * massRatio1; cell.y -= d2y * mergeSpeed * massRatio1;
                        c2.x += d2x * mergeSpeed * massRatio2; c2.y += d2y * mergeSpeed * massRatio2;

                        let largerRadius = Math.max(cell.r, c2.r);
                        if (d2 < largerRadius * 0.3) {
                            if (cell.mass > c2.mass) { cell.mass += c2.mass; cell.r = getRadius(cell.mass); p.cells.splice(j, 1); j--; }
                            else { c2.mass += cell.mass; c2.r = getRadius(c2.mass); p.cells.splice(i, 1); i--; break; }
                        }
                    } else {
                        let overlap = combinedRadius - d2; let stiffness = 0.5;
                        let forceX = (d2x / d2) * overlap * stiffness; let forceY = (d2y / d2) * overlap * stiffness;
                        let massRatio1 = c2.mass / (cell.mass + c2.mass); let massRatio2 = cell.mass / (cell.mass + c2.mass);
                        cell.x += forceX * massRatio1; cell.y += forceY * massRatio1;
                        c2.x -= forceX * massRatio2; c2.y -= forceY * massRatio2;
                    }
                }
            }

            for (let f = gameState.foods.length - 1; f >= 0; f--) {
                let dx = cell.x - gameState.foods[f].x; let dy = cell.y - gameState.foods[f].y;
                if (dx*dx + dy*dy < cell.vr*cell.vr) {
                    cell.mass += gameState.foods[f].mass; cell.r = getRadius(cell.mass); gameState.foods.splice(f, 1); createFood();
                }
            }

            for (let w = gameState.ejectedMass.length - 1; w >= 0; w--) {
                let dx = cell.x - gameState.ejectedMass[w].x; let dy = cell.y - gameState.ejectedMass[w].y;
                if (dx*dx + dy*dy < cell.r*cell.r) {
                    cell.mass += gameState.ejectedMass[w].mass; cell.r = getRadius(cell.mass); gameState.ejectedMass.splice(w, 1);
                }
            }

            for (let v = gameState.viruses.length - 1; v >= 0; v--) {
                let vir = gameState.viruses[v];
                let distReq = cell.r - vir.r * 0.5;
                let dx = cell.x - vir.x; let dy = cell.y - vir.y;
                if (cell.mass > vir.mass * 1.3 && (dx*dx + dy*dy < distReq*distReq)) {
                    gameState.viruses.splice(v, 1); createVirus(Math.random()*MAP_SIZE, Math.random()*MAP_SIZE);
                    cell.mass += 25; cell.r = getRadius(cell.mass);
                    let maxSplits = 16 - p.cells.length;
                    if (maxSplits > 0) {
                        cell.lastMerge = Date.now();
                        for(let k=0; k<maxSplits; k++) {
                            let cMass = 16;
                            if(cell.mass - cMass < 35) break;
                            cell.mass -= cMass; cell.r = getRadius(cell.mass); cell.visualMass = cell.mass; cell.vr = getRadius(cell.mass);
                            let ang = Math.random() * Math.PI * 2;
                            p.cells.push({ x: cell.x + Math.cos(ang)*10, y: cell.y + Math.sin(ang)*10, mass: cMass, visualMass: cMass, r: getRadius(cMass), vr: getRadius(cMass), vx: Math.cos(ang)*45, vy: Math.sin(ang)*45, lastMerge: Date.now() });
                        }
                    }
                }
            }
        }
        p.score = Math.floor(pMass);
        
        if (p.cells.length === 0) {
            if (p.isBot) { p.cells.push({ x: Math.random()*MAP_SIZE, y: Math.random()*MAP_SIZE, mass: 30, visualMass: 30, r: getRadius(30), vr: getRadius(30), vx: 0, vy: 0, lastMerge: Date.now() }); }
            else { io.to(p.id).emit('youDied'); delete gameState.players[id]; }
        }
    }

    let pIds = Object.keys(gameState.players);
    for (let i = 0; i < pIds.length; i++) {
        let p1 = gameState.players[pIds[i]];
        for (let j = 0; j < pIds.length; j++) {
            if (i === j) continue;
            let p2 = gameState.players[pIds[j]];
            for (let c1 = p1.cells.length - 1; c1 >= 0; c1--) {
                for (let c2 = p2.cells.length - 1; c2 >= 0; c2--) {
                    let cell1 = p1.cells[c1]; let cell2 = p2.cells[c2];
                    if (!cell1 || !cell2) continue;
                    let distReq = cell1.r - cell2.r * 0.4;
                    let dx = cell1.x - cell2.x; let dy = cell1.y - cell2.y;
                    if (cell1.mass > cell2.mass * 1.1 && (dx*dx + dy*dy < distReq*distReq)) {
                        cell1.mass += cell2.mass; cell1.r = getRadius(cell1.mass); p2.cells.splice(c2, 1);
                    }
                }
            }
        }
    }
}, 1000 / 60);

setInterval(() => { io.emit('gameState', gameState); }, 1000 / 30);

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => { console.log(`✅ Sunucu ${PORT} portunda çalışıyor.`); });