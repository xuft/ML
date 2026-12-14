// Builds the technical review of the IBPL equipment feasibility study (.docx).
// Numbers in Table 1 and the inline calculations come from ../ibpl_rls_estimate.py via rls.json.
// Usage: python ../ibpl_rls_estimate.py --json rls.json && node build_review.js ../IBPL_Feasibility_Technical_Review_Rev0.1.docx
const path = require('path');
const g = require('./rmitdoc');
const R = require(path.join(__dirname, 'rls.json'));

const out = process.argv[2] || 'review.docx';
const d = g.builder();
const sci = (x) => { const e = Math.floor(Math.log10(x)); const m = x / 10 ** e; return (Math.abs(m - 1) < 1e-9 ? '' : `${m.toFixed(2).replace(/\.?0+$/, '')}×`) + `10^{${e}}`; };
const pct = (x) => `${(100 * x).toFixed(1)} %`;
const wph = (x) => (x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2));
const A = R.assumptions;

// ---------------------------------------------------------------- title
d.TITLE(
  'Technical review: Ion Beam Projection Lithography – Equipment Development Feasibility Study',
  '离子束投影光刻（IBPL）设备制造可行性研究报告 (study dated December 2026)',
  'Review of technical basis, evidence, references and decision readiness · Rev 0.1 · 14 December 2026',
);

d.TABLE(['Item', 'Detail'], [
  ['Document reviewed', 'IBPL Equipment Development Feasibility Study, Chinese-language, 28 sections and 6 references. Undated draft ("研究日期：2026年12月"). Section numbers (§) in this review refer to that study.'],
  ['Scope', 'Physics and engineering basis, historical evidence, references, market logic, plan, risk and acceptance criteria.'],
  ['Method', 'Section-by-section technical reading. Bibliographic check of every reference by web search on 14 December 2026. Order-of-magnitude calculations with a scripted model (ibpl_rls_estimate.py, supplied with this review).'],
  ['Limitations', 'I did not access full texts of the paywalled references. Numbers that I could not trace to a primary source carry a tag. The study\'s commercial context (funder, budget envelope, jurisdiction) is not stated, so findings on cost and regulation are generic.'],
  ['Evidence tags', '[published] traced to a source listed in Section 7. [typical range] general literature range. [estimate] reviewer judgement. [calculation] arithmetic from stated inputs. [verify] check before use.'],
], g.W(1.1, 4));

// ---------------------------------------------------------------- 1 verdict
d.H1('1  Overall assessment');
d.CALLOUT('Verdict: return for revision before any funding decision', [
  'The headline recommendation is defensible: no 300 mm production tool, gated phases, no advanced-CMOS target.',
  'The analysis does not yet support that recommendation or any other. The document is a well-structured scoping outline. It is not yet a feasibility study.',
  'Three analyses decide the outcome and are absent: (1) resolution–line-edge-roughness–sensitivity (RLS) and throughput physics, (2) a cost range, (3) one application where IBPL beats an incumbent process.',
  'The historical record omits the key fact: the semiconductor industry ended IPL development in Q4 2001 in favour of EUV, and the lead developer then moved to electron multi-beam mask writers [published, R9].',
  'Two of six references have defects. One is misattributed. One DOI could not be resolved, and it carries the study\'s main performance table.',
  'Recommendation: fund only a Gate 0 desk study plus focused-beam experiments (Section 6). Commit to hardware only if Gate 0 passes.',
]);

d.H2('1.1  What the study does well');
d.P('Keep these features in the revision:');
d.B('It separates alignment repeatability from overlay (§5, §12).');
d.B('It states that 50 nm resolution is not a 50 nm node (§7).');
d.B('It does not invent a throughput or capital figure (§16.2, §22).');
d.B('It uses gated phases with exit criteria, and it buys mature subsystems (§19, §21).');
d.B('It identifies the stencil-mask topology limit and the need for complementary masks (§10.2 D).');

// ---------------------------------------------------------------- 2 major findings
d.H1('2  Major findings');

d.H2('M1  No resolution–roughness–sensitivity or throughput physics');
d.P('An ion deposits much more energy per particle in resist than an electron or a photon. Resists are therefore very sensitive to ions. Reported sensitivities of standard DUV chemically amplified resists to light ions are of order 10^{12}–10^{13} ions cm^{−2} [typical range; confirm against Hirscher et al., Microelectron. Eng. 57–58 (2001) 517, not accessed]. High sensitivity means few ions per feature. Poisson count noise then sets CD uniformity and line-edge roughness (LER).');
d.P(`Table 1 shows the effect. At 10^{13} ions cm^{−2}, a 20 nm × 20 nm square receives ${R.rows[1].n_20.toFixed(0)} ions on average, a ${pct(R.rows[1].sig_20)} (1σ) dose fluctuation [calculation]. For comparison, EUV at 30 mJ cm^{−2} delivers ${R.euv.incident_30mJ_per_nm2.toFixed(0)} photons nm^{−2} incident and about ${R.euv.absorbed_30mJ_f0p2.toFixed(0)}–${R.euv.absorbed_30mJ_f0p3.toFixed(0)} absorbed nm^{−2} [calculation; 20–30 % absorbed fraction is an estimate]. IPL at 10^{12}–10^{13} ions cm^{−2} gives 0.01–0.1 ions nm^{−2}: 40–600 times fewer absorbed quanta per area than production EUV [calculation].`);
d.P(`A higher dose reduces the noise but cuts throughput. Stochastic Coulomb interactions cap the usable current at the wafer. Melngailis et al. estimated that blur stays acceptable below about 3 µA total ion current for the design they analysed [published, R6]. Henke and Torkler modelled LER for He^{+} and H^{+} exposure of chemically amplified resist; image blur and low exposure dose were the dominant LER contributors [published, R7]. The study cites neither result and has no LER or shot-noise analysis.`);
d.P(`Consequence: at ≤50 nm, IBPL meets the same RLS trade-off that limits EUV and electron projection, from a worse starting point. A 2 % (1σ) count noise in a w × w square needs ${sci(R.dose_for_2pct['100'])} ions cm^{−2} at 100 nm, ${sci(R.dose_for_2pct['50'])} at 50 nm and ${sci(R.dose_for_2pct['20'])} at 20 nm [calculation]. At the 50 nm dose, Table 1 gives about ${wph(R.rows[2].single.wph)} WPH. At ≥100 nm the trade-off is acceptable, but optical lithography is cheaper there (M3).`);
d.LABEL('Action', 'Add an RLS section. Measure dose-to-size, contrast and LER against dose for candidate resists (Gate 0). Make "LER (3σ) ≤ target at a dose that meets the WPH target" a Phase 1 exit criterion. Replace the WPH model in §16 with the one in Section 4 (§16 row).');

d.CAPTION(`Table 1  Count noise and throughput against dose: 300 mm wafer, ${A.edge_exclusion_mm} mm edge exclusion, ${A.field_mm} mm fields (${R.fields_300} fields including partials), current at wafer ${A.current_at_wafer_A * 1e6} µA, pattern density ${A.pattern_density}, ${A.step_settle_s} s step-and-settle per field, ${A.wafer_overhead_s} s overhead per wafer`);
d.TABLE(
  ['Dose\n(ions cm^{−2})', 'Dose\n(µC cm^{−2})', 'Ions per 50×50 nm²\n(1σ noise)', 'Ions per 20×20 nm²\n(1σ noise)', 'Exposure time per wafer (s)', 'WPH\nsingle mask', 'WPH\ncomplementary pair'],
  R.rows.map((r) => [
    sci(r.dose_ions_cm2), r.dose_uC_cm2 >= 10 ? r.dose_uC_cm2.toFixed(0) : r.dose_uC_cm2.toPrecision(2),
    `${r.n_50.toFixed(0)} (${pct(r.sig_50)})`, `${r.n_20.toFixed(0)} (${pct(r.sig_20)})`,
    r.single.t_exposure_s.toFixed(0), wph(r.single.wph), wph(r.complementary.wph),
  ]),
  g.W(1.1, 0.9, 1.4, 1.4, 1.1, 0.9, 1.1),
);
d.NOTE('All rows [calculation] from ibpl_rls_estimate.py. The 3 µA current cap is [published, R6] for one historical design. Pattern density, step-and-settle time and wafer overhead are [estimate]. Count noise is the Poisson 1σ of the mean ion count in the stated square; it is a lower bound on dose noise, because acid diffusion, secondary electrons and development add to it. At low dose the stage overhead dominates; at high dose the current cap dominates.');

d.H2('M2  Historical record incomplete; lessons not drawn');
d.B('IMS states that in Q4 2001 the semiconductor industry decided to focus on EUV lithography and end further IPL development [published, R9]. The study\'s technical evidence (2001–2002) therefore comes from the final phase of a programme the industry stopped. The study does not say this or why.');
d.B('IMS (now IMS Nanofabrication) moved from ions to electrons. It showed a proof-of-concept multi-beam mask writer in 2010 and a first commercial multi-beam mask writer in 2014 [published, R9]. Intel describes IMS as a majority-owned subsidiary and the technology leader for multi-beam mask writers [published, R10]. The team that built the IPL tool chose a programmable-aperture, maskless architecture over a stencil mask for its own commercial future.');
d.B('Electron projection went further than IPL. Nikon shipped a full-field EPL tool (NSR-EB1A) to Selete in 2003 [published, R11]. Contemporary commentary identified throughput as the obstacle [published, R12]. EPL did not enter volume production, and Nikon\'s current lithography line-up lists no EPL tool [verify against a Nikon statement].');
d.LABEL('Action', 'Add a section "Why IPL and EPL stopped". List each historical cause (throughput, mask cost and defects, complementary masks, ecosystem). For each, state what has changed since 2001 that removes it. A cause with no change remains a live risk.');

d.H2('M3  Market selection ignores the real differentiators');
d.P('The proposed markets (§23: MEMS, micro-optics, sensors, R&D tools, special substrates) mostly need features of 100 nm and larger. At that scale mature, lower-cost incumbents exist: i-line and KrF steppers (often refurbished), nanoimprint lithography, displacement Talbot lithography for periodic optics, and electron-beam lithography for low volume. The study compares IBPL only with EBPL and EUV, which are not the competitors in these markets.');
d.P('The study does not use the properties that could give IBPL a real advantage:');
d.B('Negligible proximity effect for light ions: no backscattered-electron halo. The MEDEA test work reported 50 nm lines and spaces without proximity effect in standard DUV resist [published, R5].');
d.B('Large depth of focus from the small beam convergence angle [typical range for charged-particle projection; quantify for the proposed column]. This supports the non-planar substrate claim (§18 B) only if it is quantified.');
d.B('Resistless, parallel ion modification of materials through a stencil. IMS and IBM patterned magnetic films this way [published, R3]. Helium-ion microscopes and FIBs already do such modification serially; a projector would do it in parallel over a field. Candidate uses: patterned magnetic media, ion-irradiation-defined superconducting junctions, defect engineering in 2D materials, resistless patterned doping. These are candidates only; each needs a customer and a dose–property calibration.');
d.LABEL('Action', 'Re-scope around applications where no optical process can substitute. Move customer discovery (§23 last paragraph) into Gate 0. Add a competitor table against the incumbents named above, with resolution, field, cost per wafer and substrate compatibility.');

d.H2('M4  Architecture not compared with simpler options');
d.P('The study selects a 4:1 projection column (§4). The column is the hardest, slowest and most expensive subsystem. The study\'s own sources show a simpler route:');
d.B('Its Reference 1 is 1:1 masked ion-beam proximity printing, not projection, and its abstract targets MEMS with fields larger than 100 mm × 100 mm [published, R4].');
d.B('The 50 nm resist process was established on the IMS 1:1 proximity tool and only then transferred to the projection tool [published, R2 abstract].');
d.B('The 2002 IMS paper (study Reference 6) gives a proximity-printing design with 88 mm fields [published, R3; design value, not a result].');
d.B('Neutral-particle proximity lithography removes charge-related artefacts on insulators [published, R8].');
d.P('For fixed patterns and large fields (MEMS, optics, parallel modification), 1:1 proximity printing removes the projection optics. Its costs are a 1× mask (harder to make), mask heating from the full beam, and blur from beam divergence across the mask–wafer gap.');
d.LABEL('Action', 'Add a trade study: 4:1 projection, 1:1 ion proximity, neutral-particle proximity, serial focused ion beam, and electron multi-beam. Score each on resolution, field, mask cost, throughput, substrate compatibility, development cost and time.');

d.H2('M5  No cost basis');
d.P('The study declines to give a capital figure (§22). This avoids false precision, but a feasibility study must bound cost. Without a range, no gate can trade cost against risk, and a funder cannot compare IBPL with buying an existing tool.');
d.LABEL('Action', 'Prepare a Class 5 estimate per phase (AACE International 18R-97; expected accuracy −20 % to −50 % low, +30 % to +100 % high [published, R13]). List the major items: HV supplies, column electrodes, ion source, stage and interferometry, vacuum, mask fabrication, metrology, and staff-years. Include stencil-mask supply; historically it needed a dedicated mask house.');

d.H2('M6  Schedule not supported');
d.P('Phase 2 allots 12 months (months 6–18) to build and integrate an ion source, a 4:1 projection column, a stencil mask, a vacuum chamber and calibration software. The historical process development tool was built by a consortium (IMS, Infineon, Leica, Fraunhofer ISiT, IMS Chips). Its ion-optical system was switched on in Q4 2000 [published, R1/R5]. IMS had built ion projectors since its founding in 1985 [published, R9]. A new team without that base will need longer, not shorter.');
d.LABEL('Action', 'Build the schedule from long-lead items (ppm-stable HV supplies, precision electrodes, mask development cycles) and from staff availability. Give each phase duration as a range [estimate].');

d.H2('M7  Regulation, intellectual property and skills are missing');
d.B('Export control. Lithography equipment and key components (precision stages, laser interferometers, high-stability HV supplies) can fall under Wassenaar Arrangement Category 3 controls and national lists (for example Australia\'s DSGL or the US EAR). The "buy mature components" strategy (§21) depends on classification and licensing. Obtain a formal classification [verify].');
d.B('Freedom to operate. Core 1990s IPL patents have probably expired; later multi-beam and charged-particle-optics patents remain active. Commission a freedom-to-operate search.');
d.B('Skills. Practical IPL experience sits with a small group, mostly from the former IMS–Infineon programme. The team table (§20) does not say how the project will get access to it.');

// ---------------------------------------------------------------- 3 references
d.H1('3  Reference audit');
d.TABLE(['#', 'As cited in the study', 'Check result', 'Consequence'], [
  ['1', 'Hammel et al., Microelectron. Eng., 1996. doi:10.1016/0167-9317(95)00236-7', 'Exists: Microelectron. Eng. 30 (1996) 241–244. Author order differs between index records (Fallmann et al. vs Hammel et al.) [verify].', '1:1 proximity printing, not projection. It supports M4. It does not support projection performance claims.'],
  ['2', 'Loeschner et al., Microelectron. Eng., 2001. doi:10.1016/S0167-9317(01)00506-8', 'Exists. Authors are Kaesmaier R., Ehrmann A., Löschner H.; Microelectron. Eng. 57–58 (2001) 145–153.', 'First author misattributed. The abstract confirms the column integration and 150/200 mm masks. The "<3 nm (3σ) alignment repeatability in air" (§5) is [unverified]: full text not accessed.'],
  ['3', 'Loeschner et al., J. Vac. Sci. Technol. B, 2001. doi:10.1116/1.1421562', '[unverified]. No record found for this title in J. Vac. Sci. Technol. B, and no record for this DOI.', 'This is the source of the §6 table (100 nm full field, 75 nm local, ~0.01 % magnification error). Resolve the DOI at doi.org and check title, authors and values. Until then treat the table as unsupported.'],
  ['4', 'No author given, Microelectron. Eng., 2002. doi:10.1016/S0167-9317(02)00529-4', 'Exists: Hirscher S. et al., Microelectron. Eng. 61–62 (2002) 301–307.', 'Add authors. The abstract says the 50 nm resist process was set up on the 1:1 proximity tool and transferred to the projection tool. Check in the full text whether 50 nm (local) and 75 nm (full field) were shown on the projection tool.'],
  ['5', 'Nanomaterials review, 2022 (PMC9414268)', 'Exists: Sharma E. et al., Nanomaterials 12 (2022) 2754. doi:10.3390/nano12162754.', 'Broad secondary review. Not suitable as evidence for tool performance.'],
  ['6', 'SPIE, 2002. doi:10.1117/12.472336', 'Exists: Loeschner H., Stengl G., Buschbeck H. et al., Proc. SPIE 4688 (2002).', 'Add authors. Its sub-20 nm and 88 mm field values are design targets, not results. It reports resistless magnetic-film patterning with IBM, which supports M3.'],
], g.W(0.25, 1.6, 1.9, 2.2), 17);
d.P('Missing primary sources that the revision should cite: the Melngailis et al. review of IPL (R6), the Henke and Torkler LER model (R7), the MEDEA status report by Bruenger et al. (R5), the resist-process paper by Hirscher et al. (2001), and the neutral-particle lithography work (R8).');

// ---------------------------------------------------------------- 4 section comments
d.H1('4  Section-by-section comments');
d.TABLE(['Study §', 'Issue', 'Recommended change'], [
  ['Title, §0', '"MIPL / IBPL" are not standard terms. The literature uses IPL (ion projection lithography) and MIBL (masked ion-beam lithography, proximity).', 'Use the standard terms so that prior-art searches find the relevant work.'],
  ['§1, §6', `"Magnification error ≈0.01 %". A 1×10^{−4} error moves the corner of a 12.5 mm field by ${R.misc['mag_1e-4_corner_nm'].toFixed(0)} nm [calculation]. That is incompatible with any overlay target.`, 'Check against the source (Reference 3 is [unverified]). The value is probably a transcription error; state it in ppm with its definition.'],
  ['§1 vs §6', 'The summary quotes 75 nm full field; the §6 table quotes 100 nm full field. They come from different papers and years.', 'Report each value with year, tool state and source.'],
  ['§4', 'Ion species and energy are chosen without numbers.', 'Select by: stopping power in resist (sets sensitivity and hence count noise), range against resist thickness (sets substrate penetration), mask sputter yield (sets mask life) and implantation stress in the membrane. H^{+} gives more ions per dose (better count statistics) and longer range; He^{+} the reverse; heavier ions stop in the resist but erode the mask faster. Run SRIM/TRIM for each candidate.'],
  ['§4, §8', 'No ion-source specification.', 'Specify energy spread (sets chromatic blur), virtual source size and brightness, current stability and species purity.'],
  ['§9', 'Space charge is mentioned only as "beam broadening".', 'Separate global space charge (compensable by refocusing) from stochastic Coulomb interactions (trajectory displacement and Boersch energy broadening), which set the current cap and hence throughput (M1). Report the current at which this blur reaches a stated fraction of the target CD.'],
  ['§10', 'Mask heating, implantation stress, protection and contamination are missing.', `(a) Heating: Si expands by 2.6×10^{−6} K^{−1} [typical range], i.e. ${R.misc.mask_nm_per_K.toFixed(0)} nm per K at the edge of a 50 mm mask field and ${R.misc.wafer_nm_per_K.toFixed(0)} nm per K at the wafer after 4:1 reduction [calculation]. Magnification correction removes the uniform part; gradients remain. (b) Implantation stress: the historical solution was a carbon protective layer on the Si membrane [published, R5]. (c) An open stencil cannot take a pellicle, so particles print as repeating defects: specify inspection and cleaning. (d) Contamination growth at aperture edges changes CD over mask life. (e) Complementary-mask pairs halve throughput (Table 1) and add a stitching term to overlay.`],
  ['§11', 'Vacuum is specified only as "high vacuum".', 'Add a hydrocarbon partial-pressure limit and a resist-outgassing budget. Contamination of stencil and electrodes is an availability driver, as in EUV.'],
  ['§12', 'No overlay budget.', 'Build one: mask placement and thermal distortion, pattern-lock residuals, charging-induced deflection, wafer heating, stage and interferometer, wafer distortion. Name the overlay measurement method.'],
  ['New', 'Charging is not addressed.', 'Positive ions and secondary-electron emission charge insulating resists and substrates, which deflects the beam and displaces patterns. Neutral-particle lithography was developed to remove this [published, R8]. Micro-optics and "special substrates" (§23) are often glass. Add charge neutralisation (for example an electron flood, as used in helium-ion microscopy) and a test on the target substrates.'],
  ['§13', 'The resist programme is generic.', 'Test non-chemically-amplified resists (PMMA, HSQ, metal-oxide) as well as chemically amplified ones; acid-diffusion blur can exceed ion straggle. The measured sensitivity, contrast and LER-against-dose data are the inputs to Table 1.'],
  ['§14', 'The damage hazards and test methods do not match the dose regime.', 'See Section 5.'],
  ['§16', 'The WPH model omits dose, current, pattern density and masks per layer.', 'Use T_{field} = D·A·ρ / I + t_{step} and N_{exposures} = N_{field} × n_{masks}, with D the dose (C cm^{−2}), A the field area, ρ the pattern density and I the current at the wafer.'],
  ['§17', 'The comparison table omits the parameters that separate the options.', 'Add: absorbed quanta per nm² at production dose; proximity effect; depth of focus; mask protection (pellicle possible or not); highest demonstrated throughput. Check the mask entry for EBPL: SCALPEL used scattering membrane masks; the Nikon/IBM programme used different mask types [verify].'],
  ['§19', 'Phase 1 (6 months) covers source tests, optics simulation, mask design, vacuum design and resist tests.', 'Plausible only if the source is bought and resist tests use an existing beam (Section 6). Phase 2 duration: see M6.'],
  ['§24', 'The matrix rates severity only.', 'Use likelihood × consequence with residual risk after controls. Add: RLS/count noise, charging, mask heating, export-control classification, freedom to operate, key-staff access and stencil-mask supply. RLS is probably the highest technical risk and is absent. Wafer damage is probably over-rated once the dose regime is fixed (Section 5).'],
  ['§25', 'Availability ≥90–95 % is a production metric.', 'It is not meaningful for an R&D tool. Replace with quantitative exit criteria per phase (examples in Section 6).'],
], g.W(0.55, 1.8, 3.6), 17);

// ---------------------------------------------------------------- 5 damage
d.H1('5  Substrate damage: hazards and test methods');
d.P('The study lists vacancies, interstitials, collision cascades, implantation and local amorphisation (§14). The dose regime decides which of these matter.');
d.B('Lithographic fluences are about 10^{12}–10^{14} ions cm^{−2} (Table 1). He-implanted Si forms bubbles and cavities only at about 10^{16} cm^{−2} and above [typical range]. Local amorphisation by light ions is not a realistic outcome at lithographic fluences.');
d.B('The ions pass through the resist. Penetration is about 100 nm of resist per 10 keV [published, MRS Symp. Proc. 636 (2001); verify which paper], so at 50–150 keV they reach the substrate through any practical resist. Range in Si is of order hundreds of nanometres [estimate; take values from SRIM for the chosen species and energy].');
d.B(`The realistic hazards are (i) ionising dose in gate and interlayer dielectrics and (ii) low-density point defects near the end of range, which reduce carrier lifetime. For scale: 10^{12} ions cm^{−2} deposits about ${sci(R.tid_Gy.ion_1e12_S50)}–${sci(R.tid_Gy.ion_1e12_S150)} Gy in SiO_{2} for an assumed electronic stopping power of 50–150 eV nm^{−1}; 100 keV electron-beam lithography at 300 µC cm^{−2} deposits about ${sci(R.tid_Gy.ebl_300uC_S0p8)} Gy [calculation; stopping powers are estimates, take them from SRIM and NIST ESTAR]. At 10^{12}–10^{13} ions cm^{−2} the ionising dose is therefore at or below that of a typical electron-beam exposure, which device processes already manage with anneals; at 10^{14} cm^{−2} and above it is higher. Displacement damage is the ion-specific term.`);
d.P('Several methods listed in §14 cannot see damage in this regime:');
d.TABLE(['Method in §14', 'Problem at 10^{12}–10^{14} cm^{−2}', 'Use instead'], [
  ['XPS', 'Samples the top few nm. The damage sits near the end of range, hundreds of nm deep.', 'MOS-capacitor C–V and conductance (flat-band shift, D_{it}), gate-leakage I–V; for example a Keithley 4200A-SCS with CVU.'],
  ['AFM', 'Measures topography, not sub-surface point defects. Useful only for resist and pattern metrology.', 'Minority-carrier lifetime (µ-PCD or QSSPC).'],
  ['Raman', 'The c-Si phonon linewidth responds only at much higher damage levels [typical range].', 'DLTS for deep levels; positron annihilation spectroscopy for vacancies.'],
  ['SIMS', 'He is nearly undetectable by SIMS because of its high ionisation potential. Background H masks implanted H.', 'For H^{+}, expose with D^{+} as an isotopic marker so SIMS can separate implant from background.'],
  ['TEM', 'Shows bubbles or extended defects only at high fluence.', 'Use only on high-fluence control samples to bracket the effect.'],
], g.W(0.8, 2.4, 2.4), 17);

// ---------------------------------------------------------------- 6 gate 0
d.H1('6  Recommended Gate 0 before any hardware');
d.P('Purpose: decide go or no-go on physics, market and cost before building a column. Duration 3–6 months [estimate].');
d.TABLE(['Work package', 'Content', 'Output'], [
  ['G0-1  RLS model', 'Extend Table 1 with measured resist data and a blur model (source energy spread, Coulomb interactions, straggle).', 'Achievable CD and LER against WPH for each candidate application.'],
  ['G0-2  Focused-beam experiments', 'Use an existing helium-ion microscope, FIB or implanter with a stencil to measure dose-to-size, contrast and LER against dose, and to expose MOS-capacitor damage samples. Note the energy gap: helium-ion microscopes typically run at ≤30–35 keV [typical range; check the tool] against 50–150 keV in projection designs. Map the difference with SRIM and use an implanter for the higher energies.', 'Measured inputs for G0-1; damage data with the methods in Section 5.'],
  ['G0-3  Application discovery', 'Structured interviews in the parallel-modification, MEMS and micro-optics segments. Competitor comparison against the incumbents in M3.', 'At least one application with a quantified cost or capability advantage.'],
  ['G0-4  Architecture and cost', 'Trade study (M4) and Class 5 estimate (M5).', 'Preferred architecture with a cost range per phase.'],
  ['G0-5  Regulatory and IP screen', 'Export-control classification and freedom-to-operate search (M7).', 'No blocker, or a stated mitigation.'],
], g.W(1.2, 3, 1.8), 17);
d.P('Example exit criteria (the project sets the numbers):');
d.N('Measured LER (3σ) at or below the application target, at a dose that gives the target WPH in the G0-1 model.');
d.N('One named application where IBPL beats the best incumbent on cost per wafer or on capability, with a customer who confirms the need.');
d.N('Cost range for Phases 1–3 inside the funder\'s envelope.');
d.N('No export-control or freedom-to-operate blocker.');

// ---------------------------------------------------------------- 7 refs
d.H1('7  Sources used in this review');
d.REFS([
  'Kaesmaier R, Ehrmann A, Löschner H. Ion projection lithography: status of tool and mask developments. Microelectron. Eng. 57–58 (2001) 145–153. doi:10.1016/S0167-9317(01)00506-8. (Abstract only.)',
  'Hirscher S, et al. Ion projection lithography below 70 nm: tool performance and resist process. Microelectron. Eng. 61–62 (2002) 301–307. doi:10.1016/S0167-9317(02)00529-4. (Abstract only.)',
  'Loeschner H, Stengl G, Buschbeck H, et al. Large-field ion optics for projection and proximity printing and for maskless lithography (ML2). Proc. SPIE 4688 (2002). doi:10.1117/12.472336. (Abstract only.)',
  'Fallmann W / Hammel E, et al. (author order differs between records). Masked ion beam lithography for proximity printing. Microelectron. Eng. 30 (1996) 241–244. doi:10.1016/0167-9317(95)00236-7. (Abstract only.)',
  'Bruenger WH, Kaesmaier R, Loeschner H, Springer R. Status of ion projection lithography. MRS Symp. Proc. 636 (2001). (Abstract and excerpt only.)',
  'Melngailis J, Mondelli AA, Berry IL, Mohondro R. A review of ion projection lithography. J. Vac. Sci. Technol. B 16 (1998) 927–957. doi:10.1116/1.590052.',
  'Henke W, Torkler M. Modeling of edge roughness in ion projection lithography. 1999. doi:10.1116/1.590963 (journal assumed J. Vac. Sci. Technol. B [verify]).',
  'Craver B, Nounu H, Wasson J, Wolfe JC. Neutral particle proximity lithography: non-contact nanoscale printing without charge-related artifacts. J. Vac. Sci. Technol. B 26 (2008) 1866–1870.',
  'IMS Nanofabrication. Company history. https://www.ims.co.at/en/company/history/ (accessed 14 December 2026).',
  'Intel Corporation. Intel to sell minority stake in IMS Nanofabrication business to TSMC. News release, September 2023.',
  'Nikon Precision. Nikon ships next-generation electron beam stepper to Selete for 65 nm development. News release, 2003.',
  'IEEE Spectrum. Loser: a promising lithography gets stuck (electron projection lithography). c. 2004 [verify date].',
  'AACE International. Recommended Practice 18R-97: Cost estimate classification system – as applied in engineering, procurement and construction for the process industries.',
  'ibpl_rls_estimate.py (supplied with this review). Deterministic count-noise, throughput and absorbed-dose estimates; run with --selftest to check.',
]);

g.write(d, {
  headerTitle: 'Technical Review – IBPL Equipment Feasibility Study',
  docTitle: 'Technical review of the IBPL equipment development feasibility study',
  rev: '0.1', date: '14 December 2026',
  preparedBy: 'Chenglong Xu',
  centreNote: 'Draft for discussion',
}, out);
