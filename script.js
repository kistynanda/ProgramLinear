
document.getElementById('solve-btn').addEventListener('click', solveSimplex);

function solveSimplex() {
    document.getElementById('error-message').textContent = '';
    document.getElementById('solution-container').innerHTML = '';

    try {
        const objectiveType = document.getElementById('objective-type').value;
        const objectiveStr = document.getElementById('objective').value;
        const constraintsStr = document.getElementById('constraints').value;

        if (!objectiveStr.trim()) throw new Error('Fungsi tujuan harus diisi');
        if (!constraintsStr.trim()) throw new Error('Kendala harus diisi');

        const objective = parseObjective(objectiveStr, objectiveType);
        const constraints = parseConstraints(constraintsStr);
        const standardForm = convertToStandardForm(objective, constraints);
        const solution = simplexMethod(standardForm);
        displaySolution(solution);

    } catch (error) {
        document.getElementById('error-message').textContent = 'Error: ' + error.message;
    }
}

function parseObjective(objectiveStr, type) {
    let str = objectiveStr.replace(/\s/g, '').toLowerCase();
    const coefficients = {};
    const regex = /([+-]?\d*\.?\d*)([a-z]\d*)/g;
    let match;
    while ((match = regex.exec(str)) !== null) {
        const coefStr = match[1];
        const variable = match[2];
        let coefficient = 0;
        if (coefStr === '' || coefStr === '+') coefficient = 1;
        else if (coefStr === '-') coefficient = -1;
        else coefficient = parseFloat(coefStr);
        coefficients[variable] = coefficient;
    }
    return { type: type, coefficients: coefficients };
}

function parseConstraints(constraintsStr) {
    const constraints = [];
    const lines = constraintsStr.split('\n');
    for (const line of lines) {
        if (line.trim() === '') continue;
        const constraint = { coefficients: {}, rhs: 0, type: '<=' };
        const parts = line.split(/<=|>=|=/);
        if (parts.length !== 2) throw new Error(`Format kendala tidak valid: ${line}`);
        if (line.includes('<=')) constraint.type = '<=';
        else if (line.includes('>=')) constraint.type = '>=';
        else if (line.includes('=')) constraint.type = '=';
        const leftStr = parts[0].replace(/\s/g, '').toLowerCase();
        const regex = /([+-]?\d*\.?\d*)([a-z]\d*)/g;
        let match;
        while ((match = regex.exec(leftStr)) !== null) {
            const coefStr = match[1];
            const variable = match[2];
            let coefficient = 0;
            if (coefStr === '' || coefStr === '+') coefficient = 1;
            else if (coefStr === '-') coefficient = -1;
            else coefficient = parseFloat(coefStr);
            constraint.coefficients[variable] = coefficient;
        }
        constraint.rhs = parseFloat(parts[1].trim());
        constraints.push(constraint);
    }
    return constraints;
}

function convertToStandardForm(objective, constraints) {
    const allVariables = new Set();
    for (const variable in objective.coefficients) allVariables.add(variable);
    for (const constraint of constraints) {
        for (const variable in constraint.coefficients) allVariables.add(variable);
    }
    const variables = Array.from(allVariables).sort();
    const matrix = [];
    const rhs = [];
    const objectiveRow = [];
    for (const variable of variables) objectiveRow.push(objective.coefficients[variable] || 0);
    if (objective.type === 'min') {
        for (let i = 0; i < objectiveRow.length; i++) objectiveRow[i] = -objectiveRow[i];
    }
    let slackCount = 0;
    let artificialCount = 0;
    const slackVars = [];
    const artificialVars = [];

    for (const constraint of constraints) {
        const row = [];
        for (const variable of variables) row.push(constraint.coefficients[variable] || 0);
        if (constraint.type === '<=') {
            slackVars.push(`s${++slackCount}`);
            rhs.push(constraint.rhs);
        } else if (constraint.type === '>=') {
            slackVars.push(`s${++slackCount}`);
            artificialVars.push(`a${++artificialCount}`);
            rhs.push(constraint.rhs);
        } else if (constraint.type === '=') {
            artificialVars.push(`a${++artificialCount}`);
            rhs.push(constraint.rhs);
        }
        matrix.push(row);
    }

    const M = 1000000;
    for (let i = 0; i < slackCount; i++) objectiveRow.push(0);
    for (let i = 0; i < artificialCount; i++) objectiveRow.push(-M);

    let slackIndex = 0;
    let artificialIndex = 0;
    for (let i = 0; i < matrix.length; i++) {
        const constraint = constraints[i];
        for (let j = 0; j < slackCount; j++) matrix[i].push(j === slackIndex ? 1 : 0);
        if (constraint.type === '>=' || constraint.type === '=') {
            for (let j = 0; j < artificialCount; j++) matrix[i].push(j === artificialIndex ? 1 : 0);
            artificialIndex++;
        } else {
            for (let j = 0; j < artificialCount; j++) matrix[i].push(0);
        }
        if (constraint.type === '<=' || constraint.type === '>=') slackIndex++;
    }

    return {
        variables: variables.concat(slackVars).concat(artificialVars),
        objective: objectiveRow,
        constraints: matrix,
        rhs: rhs,
        basicVariables: Array.from({ length: matrix.length }, (_, i) => constraints[i].type === '<=' ? `s${i + 1}` : `a${i + 1}`)
    };
}

function simplexMethod(standardForm) {
    const iterations = [];
    let currentTableau = createInitialTableau(standardForm);

    // push initial snapshot (no entering/leaving yet)
    iterations.push(JSON.parse(JSON.stringify(currentTableau)));

    let iterationCount = 0;
    const maxIterations = 50;

    while (iterationCount < maxIterations) {
        const enteringIndex = findEnteringVariable(currentTableau);
        if (enteringIndex === -1) break; // optimal

        const leavingIndex = findLeavingVariable(currentTableau, enteringIndex);
        if (leavingIndex === -1) throw new Error('Masalah tidak terbatas');

        // store entering/leaving indices for this tableau snapshot (before pivot)
        currentTableau.entering = enteringIndex;
        currentTableau.leaving = leavingIndex;

        // push snapshot BEFORE pivot so rasio terlihat
        iterations.push(JSON.parse(JSON.stringify(currentTableau)));

        // pivot and continue
        currentTableau = pivot(currentTableau, enteringIndex, leavingIndex);

        iterationCount++;
    }

    // push final tableau snapshot
    iterations.push(JSON.parse(JSON.stringify(currentTableau)));

    if (iterationCount >= maxIterations) throw new Error('Tidak konvergen setelah ' + maxIterations + ' iterasi');

    return {
        iterations: iterations,
        solution: extractSolution(currentTableau, standardForm.variables)
    };
}

function createInitialTableau(standardForm) {
    const tableau = [];
    const numConstraints = standardForm.constraints.length;

    for (let i = 0; i < numConstraints; i++) {
        const row = [...standardForm.constraints[i], standardForm.rhs[i]];
        tableau.push(row);
    }

    const objectiveRow = standardForm.objective.map(x => -x);
    objectiveRow.push(0);
    tableau.push(objectiveRow);

    return {
        tableau: tableau,
        basicVariables: standardForm.basicVariables,
        nonBasicVariables: standardForm.variables.filter(v => !standardForm.basicVariables.includes(v)),
        ratios: [] // will be filled by findLeavingVariable
    };
}

function findEnteringVariable(tableau) {
    const lastRow = tableau.tableau[tableau.tableau.length - 1];
    let minIndex = -1;
    let minValue = 0;
    for (let i = 0; i < lastRow.length - 1; i++) {
        if (lastRow[i] < minValue) {
            minValue = lastRow[i];
            minIndex = i;
        }
    }
    return minIndex;
}

function findLeavingVariable(tableauObj, enteringIndex) {
    const matrix = tableauObj.tableau;
    const numRows = matrix.length - 1;
    let minRatio = Infinity;
    let minIndex = -1;
    tableauObj.ratios = [];

    for (let i = 0; i < numRows; i++) {
        const pivotElement = matrix[i][enteringIndex];
        const rhs = matrix[i][matrix[0].length - 1];

        if (pivotElement > 0) {
            const ratio = rhs / pivotElement;
            tableauObj.ratios.push(ratio);
            if (ratio < minRatio) {
                minRatio = ratio;
                minIndex = i;
            }
        } else {
            tableauObj.ratios.push(null);
        }
    }

    return minIndex;
}

function pivot(tableauObj, enteringIndex, leavingIndex) {
    const newTable = JSON.parse(JSON.stringify(tableauObj.tableau));
    const pivotElement = newTable[leavingIndex][enteringIndex];

    // normalize pivot row
    for (let j = 0; j < newTable[leavingIndex].length; j++) newTable[leavingIndex][j] /= pivotElement;

    // eliminate other rows
    for (let i = 0; i < newTable.length; i++) {
        if (i === leavingIndex) continue;
        const factor = newTable[i][enteringIndex];
        for (let j = 0; j < newTable[i].length; j++) {
            newTable[i][j] -= factor * newTable[leavingIndex][j];
        }
    }

    const newBasicVariables = [...tableauObj.basicVariables];
    newBasicVariables[leavingIndex] = tableauObj.nonBasicVariables[enteringIndex];

    return {
        tableau: newTable,
        basicVariables: newBasicVariables,
        nonBasicVariables: tableauObj.nonBasicVariables,
        ratios: [] // ratios will be recomputed next iteration if needed
    };
}

function extractSolution(tableauObj, originalVariables) {
    const solution = {};
    const numConstraints = tableauObj.tableau.length - 1;

    for (const variable of originalVariables) solution[variable] = 0;

    for (let i = 0; i < numConstraints; i++) {
        const basicVar = tableauObj.basicVariables[i];
        if (originalVariables.includes(basicVar)) {
            solution[basicVar] = tableauObj.tableau[i][tableauObj.tableau[0].length - 1];
        }
    }

    solution.z = tableauObj.tableau[tableauObj.tableau.length - 1][tableauObj.tableau[0].length - 1];
    return solution;
}

function displaySolution(solutionObj) {
    const container = document.getElementById('solution-container');
    container.innerHTML = '';

    for (let i = 0; i < solutionObj.iterations.length; i++) {
        const iteration = solutionObj.iterations[i];
        const iterDiv = document.createElement('div');
        iterDiv.className = 'iteration';
        const title = document.createElement('h3');
        title.textContent = `Iterasi ${i}`;
        iterDiv.appendChild(title);

        const table = document.createElement('table');

        // header
        const headerRow = document.createElement('tr');
        headerRow.appendChild(document.createElement('th')); // BV header cell
        for (const variable of iteration.nonBasicVariables) {
            const th = document.createElement('th');
            th.textContent = variable;
            // highlight entering column header if exists
            if (iteration.entering === iteration.nonBasicVariables.indexOf(variable)) {
                th.className = 'entering';
            }
            headerRow.appendChild(th);
        }
        for (let r = 0; r < iteration.tableau.length; r++) {
            const slackTh = document.createElement('th');
            if (r < iteration.basicVariables.length) slackTh.textContent = '';
            else if (r === iteration.tableau.length - 1) slackTh.textContent = 'RHS';
            else slackTh.textContent = '';
            slackTh.style.fontWeight = 'bold';
            headerRow.appendChild(slackTh);
        }
        const rasioTh = document.createElement('th'); rasioTh.textContent = 'RASIO'; headerRow.appendChild(rasioTh);
        table.appendChild(headerRow);

        // rows
        for (let r = 0; r < iteration.tableau.length; r++) {
            const row = document.createElement('tr');

            // mark leaving row if this iteration specified leaving
            if (typeof iteration.leaving !== 'undefined' && r === iteration.leaving) {
                row.classList.add('leaving');
            }

            // Basic var cell
            const bvCell = document.createElement('td');
            if (r < iteration.basicVariables.length) bvCell.textContent = iteration.basicVariables[r];
            else if (r === iteration.tableau.length - 1) bvCell.textContent = 'Z';
            else bvCell.textContent = '';
            bvCell.style.fontWeight = 'bold';
            row.appendChild(bvCell);

            // coefficient cells
            for (let c = 0; c < iteration.tableau[r].length; c++) {
                const cell = document.createElement('td');
                // format numbers
                const isNumber = typeof iteration.tableau[r][c] === 'number' && !isNaN(iteration.tableau[r][c]);
                cell.textContent = isNumber ? iteration.tableau[r][c].toFixed(4) : iteration.tableau[r][c];

                // highlight pivot if present (entering & leaving defined and matches)
                if (typeof iteration.entering !== 'undefined' && typeof iteration.leaving !== 'undefined') {
                    if (r === iteration.leaving && c === iteration.entering) {
                        cell.classList.add('pivot');
                    }
                }

                row.appendChild(cell);
            }

            // After coefficients, RHS is last column already included in loop above.
            // Now add RATIO column (only for constraint rows)
            const ratioCell = document.createElement('td');
            if (r < iteration.tableau.length - 1) {
                const ratioVal = iteration.ratios && typeof iteration.ratios[r] !== 'undefined' && iteration.ratios[r] !== null
                    ? iteration.ratios[r]
                    : null;
                ratioCell.textContent = ratioVal !== null ? Number(ratioVal).toFixed(4) : '-';
                ratioCell.className = 'ratio-cell';
            } else {
                ratioCell.textContent = '-';
            }
            row.appendChild(ratioCell);

            table.appendChild(row);
        }

        iterDiv.appendChild(table);

        // Add analysis section for each iteration
        const analysisDiv = document.createElement('div');
        analysisDiv.className = 'analysis';
        const analysisTitle = document.createElement('h4');
        analysisTitle.textContent = 'Analisis Iterasi';
        analysisDiv.appendChild(analysisTitle);

        const analysisList = document.createElement('ul');

        if (i === 0) {
            // Initial iteration analysis
            const li1 = document.createElement('li');
            li1.textContent = 'Ini adalah tabel awal metode simplex dengan variabel basis awal (slack/artificial)';
            analysisList.appendChild(li1);

            const li2 = document.createElement('li');
            li2.textContent = 'Baris Z menunjukkan koefisien fungsi tujuan yang dinegatifkan';
            analysisList.appendChild(li2);

            if (iteration.tableau[iteration.tableau.length - 1].some(val => val < 0)) {
                const li3 = document.createElement('li');
                li3.textContent = 'Masih ada nilai negatif pada baris Z, solusi belum optimal';
                analysisList.appendChild(li3);
            }
        } else if (i < solutionObj.iterations.length - 1) {
            // Middle iterations analysis
            const enteringVar = iteration.nonBasicVariables[iteration.entering];
            const leavingVar = iteration.basicVariables[iteration.leaving];

            const li1 = document.createElement('li');
            li1.textContent = `Variabel masuk: ${enteringVar} (kolom pivot)`;
            analysisList.appendChild(li1);

            const li2 = document.createElement('li');
            li2.textContent = `Variabel keluar: ${leavingVar} (baris pivot)`;
            analysisList.appendChild(li2);

            const li3 = document.createElement('li');
            li3.textContent = `Elemen pivot: ${iteration.tableau[iteration.leaving][iteration.entering].toFixed(4)}`;
            analysisList.appendChild(li3);

            const li4 = document.createElement('li');
            li4.textContent = 'Rasio minimum menentukan variabel yang keluar dari basis';
            analysisList.appendChild(li4);

            if (iteration.tableau[iteration.tableau.length - 1].some(val => val < 0)) {
                const li5 = document.createElement('li');
                li5.textContent = 'Masih ada nilai negatif pada baris Z, iterasi dilanjutkan';
                analysisList.appendChild(li5);
            }
        } else {
            // Final iteration analysis
            const li1 = document.createElement('li');
            li1.textContent = 'Semua nilai pada baris Z sudah non-negatif';
            analysisList.appendChild(li1);

            const li2 = document.createElement('li');
            li2.textContent = 'Solusi optimal telah tercapai';
            analysisList.appendChild(li2);

            const li3 = document.createElement('li');
            li3.textContent = `Nilai optimal Z = ${solutionObj.solution.z.toFixed(4)}`;
            analysisList.appendChild(li3);
        }

        analysisDiv.appendChild(analysisList);
        iterDiv.appendChild(analysisDiv);
        container.appendChild(iterDiv);
    }

    // final solution panel (solutionObj.solution)
    const solDiv = document.createElement('div');
    solDiv.className = 'solution';
    const solTitle = document.createElement('h3');
    solTitle.textContent = 'Solusi Optimal';
    solDiv.appendChild(solTitle);

    const solList = document.createElement('ul');
    for (const variable in solutionObj.solution) {
        if (variable !== 'z') {
            const li = document.createElement('li');
            li.textContent = `${variable} = ${solutionObj.solution[variable].toFixed(4)}`;
            solList.appendChild(li);
        }
    }
    const zLi = document.createElement('li');
    zLi.textContent = `Z = ${solutionObj.solution.z.toFixed(4)}`;
    zLi.style.fontWeight = 'bold';
    solList.appendChild(zLi);

    solDiv.appendChild(solList);

    // Add interpretation of solution
    const interpretationDiv = document.createElement('div');
    interpretationDiv.className = 'analysis';
    const interpTitle = document.createElement('h4');
    interpTitle.textContent = 'Interpretasi Solusi';
    interpretationDiv.appendChild(interpTitle);

    const interpList = document.createElement('ul');
    const interpLi1 = document.createElement('li');
    interpLi1.textContent = 'Nilai variabel non-basis selalu nol dalam solusi optimal';
    interpList.appendChild(interpLi1);

    const interpLi2 = document.createElement('li');
    interpLi2.textContent = 'Nilai variabel basis ditentukan dari kolom RHS pada tabel akhir';
    interpList.appendChild(interpLi2);

    const interpLi3 = document.createElement('li');
    interpLi3.textContent = 'Solusi ini memenuhi semua kendala dan memberikan nilai optimal fungsi tujuan';
    interpList.appendChild(interpLi3);

    interpretationDiv.appendChild(interpList);
    solDiv.appendChild(interpretationDiv);

    container.appendChild(solDiv);
}
const canvas = document.getElementById("graph");
const ctx = canvas.getContext("2d");

// VARIABEL SKALA YANG BISA DIUBAH
let scale = 10; // Skala awal lebih kecil agar bisa menampung nilai besar
const midX = canvas.width / 2;
const midY = canvas.height / 2;

// Fungsi untuk update tampilan skala
function updateScaleDisplay() {
    document.getElementById("scaleValue").textContent = `Skala: ${scale}`;
}

// konversi koordinat ke pixel
function convX(x) { return midX + x * scale; }
function convY(y) { return midY - y * scale; }

// grid kartesius penuh
function drawGrid(size) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Gambar grid
    ctx.strokeStyle = "#eee";
    ctx.lineWidth = 1;

    // Hitung interval grid berdasarkan skala
    const gridInterval = scale < 5 ? 1 : scale < 10 ? 5 : 10;

    for (let x = -size; x <= size; x += gridInterval) {
        ctx.beginPath();
        ctx.moveTo(convX(x), 0);
        ctx.lineTo(convX(x), canvas.height);
        ctx.stroke();
    }
    for (let y = -size; y <= size; y += gridInterval) {
        ctx.beginPath();
        ctx.moveTo(0, convY(y));
        ctx.lineTo(canvas.width, convY(y));
        ctx.stroke();
    }

    // Sumbu X dan Y
    ctx.strokeStyle = "black";
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(canvas.width, midY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, canvas.height);
    ctx.stroke();

    // Label sumbu dengan interval yang sesuai
    ctx.fillStyle = "black";
    ctx.font = "12px Arial";

    const labelInterval = scale < 5 ? 10 : scale < 10 ? 20 : 50;

    // Label sumbu X
    for (let x = -size; x <= size; x += labelInterval) {
        if (x !== 0) {
            ctx.fillText(x, convX(x) - 10, midY + 20);
        }
    }

    // Label sumbu Y
    for (let y = -size; y <= size; y += labelInterval) {
        if (y !== 0) {
            ctx.fillText(y, midX + 10, convY(y) + 5);
        }
    }

    // Label origin
    ctx.fillText("0", midX - 10, midY + 20);
    ctx.fillText("X", canvas.width - 20, midY - 10);
    ctx.fillText("Y", midX + 10, 20);
}

// gambar garis kendala
function drawLine(a, b, c, color, label) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;

    // Hitung range yang lebih besar untuk menampung nilai c hingga 200
    const range = 250; // Meningkatkan range

    let points = [];

    // Cari titik potong dengan sumbu Y (x=0)
    if (b !== 0) {
        let y1 = c / b;
        if (Math.abs(y1) <= range) {
            points.push({ x: 0, y: y1 });
        }
    }

    // Cari titik potong dengan sumbu X (y=0)
    if (a !== 0) {
        let x1 = c / a;
        if (Math.abs(x1) <= range) {
            points.push({ x: x1, y: 0 });
        }
    }

    // Jika tidak ada titik potong dengan sumbu, cari dua titik pada garis
    if (points.length < 2) {
        // Titik dengan x = range
        if (a !== 0) {
            let y2 = (c - a * range) / b;
            if (Math.abs(y2) <= range) {
                points.push({ x: range, y: y2 });
            }
        }

        // Titik dengan x = -range
        if (a !== 0 && points.length < 2) {
            let y3 = (c - a * (-range)) / b;
            if (Math.abs(y3) <= range) {
                points.push({ x: -range, y: y3 });
            }
        }
    }

    if (points.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(convX(points[0].x), convY(points[0].y));
        ctx.lineTo(convX(points[1].x), convY(points[1].y));
        ctx.stroke();

        // Label garis
        ctx.fillStyle = color;
        ctx.font = "bold 14px Arial";
        // Posisi label di tengah garis
        const midPoint = {
            x: (points[0].x + points[1].x) / 2,
            y: (points[0].y + points[1].y) / 2
        };
        ctx.fillText(label, convX(midPoint.x) + 5, convY(midPoint.y) - 5);
    }
}

// Fungsi untuk plot grafik
function plotGraph() {
    const a = +document.getElementById("a").value || 0;
    const b = +document.getElementById("b").value || 0;
    const a1 = +document.getElementById("a1").value || 0;
    const b1 = +document.getElementById("b1").value || 0;
    const c1 = +document.getElementById("c1").value || 0;
    const a2 = +document.getElementById("a2").value || 0;
    const b2 = +document.getElementById("b2").value || 0;
    const c2 = +document.getElementById("c2").value || 0;

    // Validasi input
    if ((a1 === 0 && b1 === 0) || (a2 === 0 && b2 === 0)) {
        document.getElementById("result").innerHTML = "<p style='color: red'>Error: Koefisien kendala tidak boleh nol semua</p>";
        return;
    }

    // Size grid disesuaikan dengan skala
    const gridSize = Math.min(250, Math.ceil(400 / scale));
    drawGrid(gridSize);

    // Gambar garis kendala
    drawLine(a1, b1, c1, "blue", "Kendala 1");
    drawLine(a2, b2, c2, "green", "Kendala 2");

    // cari titik potong
    const D = a1 * b2 - a2 * b1;

    let resultHTML = "";
    let explanationHTML = "";

    if (D === 0) {
        resultHTML = "<p style='color: red'>Garis sejajar — tidak ada titik potong unik.</p>";
    } else {
        const Dx = c1 * b2 - c2 * b1;
        const Dy = a1 * c2 - a2 * c1;

        const x = Dx / D;
        const y = Dy / D;

        const Z = a * x + b * y;

        // Gambar titik potong hanya jika dalam range yang wajar
        if (Math.abs(x) <= gridSize && Math.abs(y) <= gridSize) {
            ctx.fillStyle = "red";
            ctx.beginPath();
            ctx.arc(convX(x), convY(y), 8, 0, Math.PI * 2);
            ctx.fill();

            // Label titik potong
            ctx.fillStyle = "red";
            ctx.font = "bold 14px Arial";
            ctx.fillText(`(${x.toFixed(1)}, ${y.toFixed(1)})`, convX(x) + 10, convY(y) - 10);
        }

        resultHTML =
            `<h3>🎯 Hasil Perhitungan</h3>
            <p><strong>Titik Potong:</strong> (x = ${x.toFixed(2)}, y = ${y.toFixed(2)})</p>`;

        if (a !== 0 || b !== 0) {
            resultHTML += `<p><strong>Nilai Fungsi Tujuan Z = ${Z.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}</strong></p>`;
        }

        explanationHTML =
            `<h3>📝 Penjelasan Grafik</h3>
            <p>• <span style="color: blue">Garis biru</span>: Kendala 1 (${a1}x + ${b1}y = ${c1})</p>
            <p>• <span style="color: green">Garis hijau</span>: Kendala 2 (${a2}x + ${b2}y = ${c2})</p>
            <p>• <span style="color: red">Titik merah</span>: Titik potong kedua kendala (solusi)</p>
            <p><em>💡 Tips: Gunakan zoom untuk melihat detail grafik dengan lebih jelas</em></p>`;
    }

    document.getElementById("result").innerHTML = resultHTML;
    document.getElementById("explanation").innerHTML = explanationHTML;
}

// Event Listeners
document.getElementById("plotBtn").onclick = plotGraph;

document.getElementById("zoomIn").onclick = function () {
    scale = Math.min(50, scale + 2); // Maksimal zoom in
    updateScaleDisplay();
    plotGraph();
};

document.getElementById("zoomOut").onclick = function () {
    scale = Math.max(2, scale - 2); // Minimal zoom out
    updateScaleDisplay();
    plotGraph();
};

// Auto plot saat halaman dimuat
window.onload = function () {
    updateScaleDisplay();
    plotGraph();
};

// download gambar
document.getElementById("downloadBtn").onclick = function () {
    const link = document.createElement("a");
    link.download = "hasil_grafik_program_linier.png";
    link.href = canvas.toDataURL();
    link.click();
};