import {setupScanner} from './scanner.js';
import {targetStatus,targetsForDay,adherenceDays,TARGET_KEYS} from './nutrition-status.js';
import {SPORT_OPTIONS,estimateExercise,exerciseSummary} from './exercise.js';
let adherenceRange=7,activityOpen=false;
import {WeightChart} from './weight-chart.js';
const weightChart=new WeightChart();
import {parseRenphoCSV,mergeRenpho,dailyWeights} from './renpho.js';
import {makeMealPreset,presetSelection,presetTotals} from './presets.js';
import {frequentFoods,foodKey} from './suggestions.js';
import {PlannerUI,withAmount,shiftDate} from './planner.js';
import {RecipeUI,recipeFood,recipeFoods} from './recipes.js';
import {parseFatSecretCSV,mergeFatSecret} from './fatsecret.js';
import {fixedProfile,mergeProfile} from './profile.js';
import {cloudConfig} from './cloud-config.js';
import {CloudStore} from './cloud.js';
const cloud=new CloudStore(cloudConfig);
let connected=false,syncError=false,lastCloudError='',sessionNotice='',busy=false;
let wearableDays=[],wearableWorkouts=[],wearableError='';
async function loadWearable(){try{const [days,workouts]=await Promise.all([cloud.request('/rest/v1/wearable_days?select=day,steps,distance_km,active_kcal,resting_kcal,heart_rate_avg,synced_at&order=day.desc&limit=90'),cloud.request('/rest/v1/wearable_workouts?select=external_id,day,kind,started_at,duration_min,distance_km,active_kcal,heart_rate_avg&order=day.desc&limit=200')]);wearableDays=days;wearableWorkouts=workouts;wearableError='';}catch(e){wearableDays=[];wearableWorkouts=[];wearableError='La integración con Apple Salud todavía no está configurada en Supabase.';}}
import {predictTargets,predictorMarkup,bindTargetEditor,targetEditorFields,weightTimelineMarkup} from './predictor.js';
import {foods,totals,validBackup,entryNutrients} from './data.js';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Date().toLocaleDateString('en-CA');
const initial=()=>({version:1,profile:{name:'',goal:2000,protein:120,carbs:250,fat:65},entries:[],weights:[],activities:[],custom:[],recipes:[],plans:[],presets:[],dayReviews:[]});
let state=initial();if(!cloud.configured)try{const raw=localStorage.getItem('mi-nutricion');if(raw){const parsed=JSON.parse(raw);if(validBackup(parsed))state=parsed;else alert('Los datos guardados no son compatibles. Conserva una copia antes de importar otros datos.');}}catch{alert('No se pudo leer el almacenamiento local. Comprueba que tu navegador permite guardar datos.');}
let date=today(),meal='Desayuno',foodDestination='diary',planDate=null,foodSelection=[],dialogFoodList=null,results=[],page='hoy';
const pages={hoy:['◉','Diario'],alimentacion:['▤','Alimentación'],recetas:['▧','Recetas'],calendario:['▦','Calendario'],evolucion:['↗','Evolución'],actividad:['♧','Actividad'],resumen:['▥','Resumen semanal'],perfil:['⚙','Mi perfil']};
const recipeUI=new RecipeUI({
 getRecipes:()=>state.recipes||[],
 chooseIngredient:()=>openFood('Desayuno','recipe'),
 saveRecipe:async recipe=>{state.recipes=[...(state.recipes||[]).filter(r=>r.id!==recipe.id),recipe];return save();},
 deleteRecipe:async id=>{state.recipes=(state.recipes||[]).filter(r=>r.id!==id);return save();},
 recordRecipe:(recipe,mode)=>{openFood();showResults([recipeFood(recipe,mode)]);}
});
const plannerUI=new PlannerUI({
 getActivityPresets:()=>state.activityPresets||[],getPlans:()=>state.plans||[],getEntries:()=>state.entries,getProfile:()=>state.profile,getActivities:()=>state.activities,
 addActivity:async activity=>{state.activities.push({...activity,id:crypto.randomUUID(),planned:true});return save();},
 removeActivity:async id=>{state.activities=state.activities.filter(a=>a.id!==id);return save();},
 completeActivity:async id=>{state.activities=state.activities.map(a=>a.id===id?{...a,planned:false}:a);return save();},
 navigate:day=>{date=day;$('#date').value=date;render();},
 chooseFood:(day,m)=>{planDate=day;openFood(m,'plan');},
 remove:async id=>{state.plans=(state.plans||[]).filter(p=>p.id!==id);return save();},
 changeAmount:async(id,amount)=>{state.plans=(state.plans||[]).map(p=>p.id===id?withAmount(p,amount):p);return save();},
 copy:async additions=>{state.plans=[...(state.plans||[]),...additions];return save();}
});
function selectDate(day){date=day;$('#date').value=date;render();}
$('#date').value=date;$('#date').onchange=e=>selectDate(e.target.value||today());
$('#previous-day').onclick=()=>selectDate(shiftDate(date,-1));
$('#next-day').onclick=()=>selectDate(shiftDate(date,1));
$('#today-button').onclick=()=>selectDate(today());
function toast(t){$('#toast').textContent=t;$('#toast').style.display='block';setTimeout(()=>$('#toast').style.display='none',3500);}
async function save(){
 if(!cloud.configured){try{localStorage.setItem('mi-nutricion',JSON.stringify(state));return true;}catch{toast('No se pudo guardar. Exporta una copia de seguridad.');return false;}}
 busy=true;document.querySelector('.app').inert=true;$('#food-dialog').inert=true;
 try{if(!connected)throw Error('Inicia sesión.');await cloud.save(structuredClone(state));syncError=false;return true;}
 catch(error){syncError=true;lastCloudError=error.message;$('#food-dialog').close();render();toast(error.message);return false;}
 finally{busy=false;document.querySelector('.app').inert=false;$('#food-dialog').inert=false;}
}
function downloadState(data=state){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`mi-nutricion-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function loadCloud(){const data=await cloud.load();if(data&&!validBackup(data))throw Error('Los datos remotos no son compatibles.');state=data||initial();recipeUI.reset();connected=true;syncError=false;await loadWearable();render();}
function renderGate(){
 if(!cloud.configured)return false;
 if(connected&&!syncError)return false;
 $('#title').textContent='Mi perfil';
 $('#content').innerHTML='<div class="card"><h2>Perfil</h2><p>Acceso a los registros y a la configuración de la cuenta.</p></div>'+ (syncError?`<section class="card" id="account-panel"><h2>Guardado sin confirmar</h2><p>No cierres esta pestaña sin exportar los cambios pendientes. No se ha guardado una copia en el navegador. Si hay cambios de otro dispositivo debes recargar antes de editar.</p><button id="pending-export">Exportar cambios pendientes</button> <button id="cloud-reload">Recargar desde la base de datos</button><p id="cloud-error" role="alert"></p></section>`:`<section class="card" id="account-panel"><h2>Acceso a la cuenta</h2><p>Los registros se guardan en una base de datos privada. Solo tu cuenta autorizada tiene acceso. Por privacidad, la sesión termina al recargar o cerrar la pestaña.</p><form id="login-form" class="fields"><label>Email<input type="email" name="email" required autocomplete="username"></label><label>Contraseña<input type="password" name="password" required autocomplete="current-password"></label><button class="primary">Entrar</button></form><p id="cloud-error" role="alert"></p><button id="legacy-export">Exportar datos locales antiguos</button><p id="account-status" role="status"></p></section>`);
 if($('#account-status'))$('#account-status').textContent=sessionNotice;
 if(syncError){$('#cloud-error').textContent=lastCloudError;$('#pending-export').onclick=()=>downloadState();$('#cloud-reload').onclick=async()=>{if(!confirm('Se descartarán los cambios pendientes. ¿Has exportado una copia?'))return;try{await loadCloud();}catch(e){$('#cloud-error').textContent=e.message;}};}
 else{$('#login-form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;const v=formValues(e.target);try{await cloud.login(v.email,v.password);e.target.reset();sessionNotice='Sesión iniciada.';await loadCloud();}catch(error){$('#cloud-error').textContent=error.message;}finally{button.disabled=false;}};$('#legacy-export').onclick=()=>{try{const data=JSON.parse(localStorage.getItem('mi-nutricion'));if(!validBackup(data))throw Error();downloadState(data);}catch{toast('No se encontraron datos antiguos válidos.');}};}
 return true;
}
function navIcon(page){const paths={hoy:'<path d="M4 4h16v17H4zM8 2v4M16 2v4M8 10h8M8 14h8M8 18h5"/>',alimentacion:'<path d="M5 3v6a3 3 0 0 0 6 0V3M8 3v18M19 21V3c-4 3-4 10 0 10"/>',recetas:'<path d="M5 3h14v18H5a2 2 0 0 1 0-4h14M5 3v14M9 7h6M9 11h6"/>',calendario:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 11h18M7 15h2M15 15h2M7 18h2"/>',evolucion:'<path d="M3 3v18h18M6 15l5-5 4 3 6-8"/>',actividad:'<circle cx="15" cy="4" r="2"/><path d="M12 8l-4 4-4 1M12 8l5 4h4M12 8l-1 7 5 3v4M11 15l-5 7"/>',perfil:'<circle cx="12" cy="8" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>'};return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[page]}</svg>`;}
function field(label,name,value='',type='number',extra=''){return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;}
function formValues(form){return Object.fromEntries(new FormData(form));}
function dayEntries(){return state.entries.filter(e=>e.date===date);}
function statusBadge(value,target,hasRecords,unit='g'){
 const status=targetStatus(value,target,hasRecords);return `<span class="nutrition-badge status-${status.kind}">${status.label} · ${status.percent}%</span>${hasRecords?`<small class="nutrition-difference">${status.difference>0?'+':''}${Math.round(status.difference*10)/10} ${unit} respecto al objetivo</small>`:''}`;
}
function rollingNutritionAverage(endDate=date,limit=7){
 const logged=[...new Set(state.entries.map(e=>e.date).filter(d=>d<=endDate))].sort().reverse().slice(0,limit);
 const selected=new Set(logged),sum=totals(state.entries.filter(e=>selected.has(e.date)));
 return {days:logged.length,values:Object.fromEntries(['kcal','p','c','f'].map(k=>[k,logged.length?sum[k]/logged.length:0]))};
}
function weeklyAverageLabel(value,days,unit,limit){
 return `<span class="rolling-average" title="Promedio de los últimos ${limit} días con comidas registradas, hasta la fecha seleccionada inclusive">Ø ${limit} reg.: ${days?Math.round(value):'—'}${days?' '+unit:''}<small> · ${days}/${limit}</small></span>`;
}
function rollingAverageLabels(key,unit,weekly,fortnightly){
 return `<div class="rolling-averages">${weeklyAverageLabel(weekly.values[key],weekly.days,unit,7)}${weeklyAverageLabel(fortnightly.values[key],fortnightly.days,unit,14)}</div>`;
}
function stats(){const t=totals(dayEntries()),targets=targetsForDay(state,date),hasRecords=dayEntries().length>0,weekly=rollingNutritionAverage(),fortnightly=rollingNutritionAverage(date,14);return `<div class="grid">${[['Proteínas','p','protein'],['Hidratos','c','carbs'],['Grasas','f','fat']].map(([n,k,g])=>`<div class="card stat status-${targetStatus(t[k],targets[g],hasRecords).kind}"><span>${n}</span><strong>${Math.round(t[k])} <span>/ ${targets[g]} g</span></strong>${rollingAverageLabels(k,'g',weekly,fortnightly)}${statusBadge(t[k],targets[g],hasRecords)}<div class="bar"><i style="width:${Math.min(100,t[k]/targets[g]*100)}%"></i></div></div>`).join('')}</div>`;}
function wearableMarkup(day){
 const d=wearableDays.find(x=>x.day===day),workouts=wearableWorkouts.filter(x=>x.day===day);
 if(!d&&!workouts.length)return '<section class="wearable-card"><h3>Apple Salud · Amazfit</h3><p class="catalog-info">'+(wearableError?esc(wearableError):'Sin datos sincronizados para este día.')+'</p></section>';
 return '<section class="wearable-card"><h3>Apple Salud · Amazfit</h3><div class="wearable-metrics">'+[['Pasos',d?.steps],['Distancia',d?.distance_km==null?null:d.distance_km+' km'],['Energía activa',d?.active_kcal==null?null:d.active_kcal+' kcal'],['Pulso medio',d?.heart_rate_avg==null?null:d.heart_rate_avg+' ppm']].map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value??'—')+'</strong></div>').join('')+'</div>'+workouts.map(w=>'<p class="wearable-workout">'+esc(w.kind)+' · '+esc(w.duration_min)+' min'+(w.distance_km!=null?' · '+esc(w.distance_km)+' km':'')+(w.active_kcal!=null?' · '+esc(w.active_kcal)+' kcal activas':'')+'</p>').join('')+'<p class="catalog-info">Datos importados, separados de las actividades manuales. Las kcal no se suman dos veces.</p></section>';
}
function activityMarkup(){
 const activities=state.activities.filter(a=>a.date===date&&!a.planned),suggested=dailyWeights(state.weights).filter(w=>w.date<=date).at(-1),weight=suggested?.weight||state.profile.predictor?.input?.weight||'';
 return `<div class="card"><details id="activity-details" ${activityOpen||page==='actividad'?'open':''}><summary>Actividad del día · ${activities.length} registros</summary><form id="activity-form" class="fields" style="margin-top:20px"><label>Preset de actividad<select id="activity-preset"><option value="">Personalizada</option>${(state.activityPresets||[]).map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label><div><button type="button" id="save-activity-preset">Guardar como preset</button> <button type="button" id="remove-activity-preset">Eliminar preset</button></div><label>Actividad<select name="type">${['Correr','Escalada','Caminar','Fuerza','Ciclismo','Natación','Yoga','Otro'].map(n=>`<option>${n}</option>`).join('')}</select></label><label id="sport-variant-label">Modalidad / ritmo<select name="variant"></select></label>${field('Duración activa (minutos)','minutes','','number','required min="1" max="1440" step="1"')}<label id="sport-weight-label">Peso usado en la estimación (kg)<input name="exerciseWeight" type="number" min="20" max="400" step="0.01" value="${esc(weight)}"></label><label id="custom-energy-label" hidden>Calorías adicionales estimadas (kcal)<input name="customKcal" type="number" min="0" max="10000" step="1" placeholder="Ej.: 400"></label>${field('Pasos (opcional)','steps','','number','min="0" max="200000"')}${field('Notas','notes','','text','maxlength="300"')}<p id="exercise-preview" class="catalog-info" role="status" style="grid-column:1/-1"></p><button class="primary">Guardar actividad</button></form><p class="catalog-info">En escalada indica solo minutos de escalada activa; excluye descansos y aseguramiento. ${suggested?'Peso sugerido: registro del '+esc(suggested.date)+'.':weight?'Peso sugerido: último cálculo del perfil.':'Indica tu peso para estimar el gasto.'} Revísalo antes de guardar. El gasto es una aproximación poblacional.</p><details><summary>Método de estimación</summary><p class="catalog-info">Extra sobre reposo ≈ (MET − 1) × 3,5 × peso en kg / 200 × minutos activos. No es una medida de reloj ni una cifra exacta. Fuentes: <a href="https://pacompendium.com/running/" target="_blank" rel="noopener">Compendio 2024 · correr</a> y <a href="https://pacompendium.com/sports/" target="_blank" rel="noopener">escalada</a>. El ejercicio ya puede estar incluido en el factor de actividad del predictor: estas calorías no se suman al objetivo ni se restan a lo ingerido.</p></details></details>${wearableMarkup(date)}<section class="daily-steps"><h3>Pasos diarios · Amazfit</h3><p class="catalog-info">Total diario de pasos de Zepp, independiente de las sesiones y sin sumar calorías automáticamente.</p><form id="daily-steps-form" class="daily-steps-form"><label>Pasos del día<input name="dailySteps" type="number" min="0" max="200000" step="1" value="${esc(state.dailySteps?.[date]??'')}" placeholder="Ej.: 12500"></label><button type="submit">Guardar pasos</button></form></section><div class="activity-list">${activities.map(a=>`<div class="food-row"><div>${esc(a.type)} · ${a.minutes} min<small>${a.energyEstimate?esc(a.energyEstimate.label)+' · ≈ '+esc(a.energyEstimate.kcal)+' kcal extra estimadas':'Sin estimación de gasto'}${a.steps?' · '+esc(a.steps)+' pasos':''}${a.notes?' · '+esc(a.notes):''}</small></div><button data-activity-delete="${esc(a.id)}" aria-label="Eliminar actividad">×</button></div>`).join('')||'<p class="empty">Sin actividades registradas para esta fecha.</p>'}</div></div>`;
}
function adherenceMarkup(){
 const end=date>today()?today():date,days=adherenceDays(state,end,adherenceRange),closed=days.filter(d=>d.closed&&d.hasRecords),caloriesOK=closed.filter(d=>d.statuses.goal.kind==='ok').length,allOK=closed.filter(d=>Object.values(d.statuses).every(s=>s.kind==='ok')).length,review=state.dayReviews?.some(r=>r.date===date);
 return `<section class="card"><div class="section-head"><h2>Seguimiento de objetivos</h2><label>Periodo<select id="adherence-range"><option value="7" ${adherenceRange===7?'selected':''}>7 días</option><option value="28" ${adherenceRange===28?'selected':''}>28 días</option></select></label></div><details class="adherence-method"><summary>Criterios de seguimiento</summary><p class="catalog-info">Comparación orientativa: por debajo de 90 % en ámbar, entre 90 y 110 % en verde, por encima de 110 % en rojo. Durante el día indica progreso, no un resultado final. Solo los días marcados completos entran en el resumen; los días incompletos o sin registros no se consideran incumplidos.</p><p class="catalog-info">Al completar se guardan sus objetivos de referencia. Editar los alimentos recalcula la comparación; cambiar los objetivos del perfil no altera la referencia de un día ya cerrado.</p></details><p>${closed.length} días completos de ${adherenceRange} · Calorías en rango: ${closed.length?caloriesOK+'/'+closed.length:'—'} · Calorías y todos los macros en rango: ${closed.length?allOK+'/'+closed.length:'—'}</p><button id="review-day" ${date>today()||(!review&&!dayEntries().length)?'disabled':''}>${review?'Reabrir día':'Marcar día completo'}</button><details class="adherence-detail"><summary>Ver detalle diario</summary><div class="adherence-scroll"><table><thead><tr><th>Fecha</th><th>Estado</th><th>Calorías</th><th>Proteína</th><th>Hidratos</th><th>Grasas</th></tr></thead><tbody>${days.map(d=>`<tr><td>${d.date}</td><td>${d.closed?'Completo':d.hasRecords?'Sin cerrar':'Sin registros'}</td>${TARGET_KEYS.map(k=>`<td><span class="nutrition-badge status-${d.statuses[k].kind}">${d.statuses[k].label} · ${d.statuses[k].percent}%</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></details></section>`;
}
function meals(){return `<div class="card"><div class="section-head"><h2>Diario de comidas</h2><span class="muted">${Math.round(totals(dayEntries()).kcal)} kcal</span></div>${['Desayuno','Comida','Cena','Tentempiés'].map(m=>{const entries=dayEntries().filter(e=>e.meal===m);return `<section class="meal"><div class="meal-head"><h3>${m} <span class="muted">· ${Math.round(totals(entries).kcal)} kcal</span></h3>${entries.length?`<button class="preset-save" data-save-preset="${m}" aria-label="Guardar ${m} como preset">Guardar preset</button>`:''}${entries.length?`<button type="button" class="meal-copy" data-copy-meal="${m}" aria-label="Copiar ${m} a otra fecha">Copiar</button>`:'' }<button data-meal="${m}" aria-label="Añadir a ${m}">+</button></div>${entries.length?entries.map(e=>`<div class="food-row"><button type="button" class="diary-food-edit" data-edit-entry="${esc(e.id)}" aria-label="Cambiar cantidad de ${esc(e.food.name)}"><span>${esc(e.food.name)}</span><small>${esc(e.quantityLabel||(e.food.basis==='portion'?e.servings+' raciones':e.grams+' g'))} · ${Math.round(entryNutrients(e).kcal)} kcal · Toca para editar</small></button><button data-delete="${e.id}" aria-label="Eliminar ${esc(e.food.name)}">×</button></div>`).join(''):'<p class="empty">Sin alimentos registrados.</p>'}${(state.plans||[]).filter(p=>p.date===date&&p.meal===m&&!state.entries.some(e=>e.planId===p.id)).map(p=>`<div class="food-row planned-row"><div><strong>Programado · ${esc(p.food.name)}</strong><small>${Math.round(entryNutrients(p).kcal)} kcal previstas · pendiente de registrar</small></div><label>${p.food.basis==='portion'?'Raciones':'Gramos'}<input data-pending-amount="${esc(p.id)}" type="number" min="0.1" max="10000" step="0.1" value="${p.food.basis==='portion'?p.servings:p.grams}" style="max-width:95px"></label><button data-log-plan="${esc(p.id)}">Registrar</button></div>`).join('')}</section>`;}).join('')}</div>`;}
function weeklyReport(){
 const days=Array.from({length:7},(_,i)=>shiftDate(today(),i-7));
 const entries=state.entries.filter(e=>days.includes(e.date));
 const activities=state.activities.filter(a=>days.includes(a.date)&&!a.planned);
 const weights=dailyWeights(state.weights||[]).filter(w=>days.includes(w.date));
 const fmt=n=>Math.round(n*10)/10;
 const total=totals(entries),loggedDays=days.filter(d=>entries.some(e=>e.date===d)).length;
 const daily=days.map(day=>{
  const foods=entries.filter(e=>e.date===day),sports=activities.filter(a=>a.date===day),t=totals(foods);
  const weight=weights.find(w=>w.date===day);
  return {day,foods,sports,t,weight};
 });
 const exercise=exerciseSummary(activities);
 const weightStart=weights[0]?.weight,weightEnd=weights.at(-1)?.weight;
 const lines=[
  '# Resumen nutricional y de actividad · últimos 7 días completos',
  `Periodo: ${days[0]} a ${days[6]} (sin incluir hoy)`,
  '',
  '## Resumen general',
  `Días con comidas registradas: ${loggedDays}/7. Los días sin registros no se consideran días de ingesta cero.`,
  `Calorías registradas: ${fmt(total.kcal)} kcal. Promedio por día con registros: ${loggedDays?fmt(total.kcal/loggedDays):'sin datos'} kcal.`,
  `Macronutrientes totales: proteínas ${fmt(total.p)} g, hidratos ${fmt(total.c)} g, grasas ${fmt(total.f)} g.`,
  `Promedio de macros por día con registros: proteínas ${loggedDays?fmt(total.p/loggedDays):'sin datos'} g, hidratos ${loggedDays?fmt(total.c/loggedDays):'sin datos'} g, grasas ${loggedDays?fmt(total.f/loggedDays):'sin datos'} g.`,
  `Actividad registrada: ${activities.length} sesiones, ${activities.reduce((n,a)=>n+(Number(a.minutes)||0),0)} minutos activos registrados.`,
  `Gasto de actividad estimado (neto): ${fmt(exercise.kcal)} kcal; sesiones sin estimación: ${exercise.missing}. No equivale al gasto energético diario total.`,
  `Peso: ${weights.length} días con mediciones; primera ${weightStart??'sin datos'} kg, última ${weightEnd??'sin datos'} kg${weightStart!=null&&weightEnd!=null?`, diferencia ${fmt(weightEnd-weightStart)} kg`:''}.`,
  '',
  '## Desglose diario'
 ];
 const watchDays=wearableDays.filter(d=>days.includes(d.day));if(watchDays.length)lines.splice(lines.indexOf('## Desglose diario'),0,`Apple Salud: ${watchDays.length}/7 días sincronizados; pasos ${watchDays.reduce((sum,d)=>sum+(d.steps||0),0)}; energía activa registrada ${Math.round(watchDays.reduce((sum,d)=>sum+(Number(d.active_kcal)||0),0))} kcal (NO sumar automáticamente a entrenamientos).`,...wearableWorkouts.filter(w=>days.includes(w.day)).map(w=>`Entrenamiento del reloj: ${w.day} · ${w.kind} · ${w.duration_min} min · ${w.distance_km??'—'} km · ${w.active_kcal??'—'} kcal activas.`));
 const stepsDays=days.filter(d=>Number.isFinite(state.dailySteps?.[d]));if(stepsDays.length)lines.splice(lines.indexOf('## Desglose diario'),0,`Pasos diarios Amazfit: ${stepsDays.reduce((sum,d)=>sum+state.dailySteps[d],0)} pasos en ${stepsDays.length}/7 días registrados (sin imputar días sin datos).`);
 for(const {day,foods,sports,t,weight} of daily){
  lines.push('',`### ${day}`,`Ingesta: ${foods.length?`${fmt(t.kcal)} kcal · P ${fmt(t.p)} g · HC ${fmt(t.c)} g · G ${fmt(t.f)} g`:'Sin comidas registradas'}`);
  for(const mealName of ['Desayuno','Comida','Cena','Tentempiés']){
   const items=foods.filter(e=>e.meal===mealName);if(!items.length)continue;
   lines.push(`**${mealName}** (${fmt(totals(items).kcal)} kcal):`);
   for(const e of items){const n=entryNutrients(e);lines.push(`- ${e.food.name}: ${e.quantityLabel||(e.food.basis==='portion'?`${e.servings} raciones`:`${e.grams} g`)} · ${fmt(n.kcal)} kcal · P ${fmt(n.p)} g · HC ${fmt(n.c)} g · G ${fmt(n.f)} g`);}
  }
  lines.push(`Actividad: ${sports.length?sports.map(a=>`${a.type||'Actividad'}${a.variant?' ('+a.variant+')':''}, ${a.minutes??'?'} min${Number.isFinite(a.energyEstimate?.kcal)?', '+a.energyEstimate.kcal+' kcal netas estimadas':''}`).join('; '):'Sin actividad registrada'}.`);
  const wearable=wearableDays.find(d=>d.day===day);lines.push(`Apple Salud: ${wearable?`${wearable.steps??'—'} pasos · ${wearable.distance_km??'—'} km · ${wearable.active_kcal??'—'} kcal activas`:'Sin sincronización'}.`);
  lines.push(`Pasos manuales: ${Number.isFinite(state.dailySteps?.[day])?state.dailySteps[day]+' pasos':'Sin datos'}.`);
  lines.push(`Peso: ${weight?.weight!=null?weight.weight+' kg':'Sin medición'}.`);
 }
 lines.push('','## Notas para el análisis','Los datos proceden de los registros guardados en Nutricion. No se imputan comidas, actividad ni peso en días sin datos. Las calorías de ejercicio son estimaciones cuando están disponibles.');
 return {text:lines.join('\n'),days,loggedDays,total,activities,weights,exercise};
}
function renderWeeklyReport(){
 const report=weeklyReport(),fmt=n=>Math.round(n*10)/10;
 $('#content').innerHTML=`<section class="card weekly-report"><h2>Exportar los 7 días anteriores</h2><p class="muted">${report.days[0]} — ${report.days[6]} · excluye el día de hoy</p><div class="grid"><div><strong>${report.loggedDays}/7</strong><small>Días con comidas</small></div><div><strong>${fmt(report.total.kcal)}</strong><small>kcal registradas</small></div><div><strong>${report.activities.length}</strong><small>Actividades</small></div><div><strong>${report.weights.length}</strong><small>Días con peso</small></div></div><p>Incluye cada comida con ingredientes, cantidades, kcal y macros; actividad con duración y gasto estimado disponible; y mediciones de peso.</p><div class="search-actions"><button type="button" id="weekly-copy" class="primary">Copiar resumen para analizar</button><button type="button" id="weekly-download">Descargar Markdown</button></div><p id="weekly-status" role="status"></p><details><summary>Vista previa del informe</summary><pre class="weekly-preview"></pre></details></section>`;
 $('#content .weekly-preview').textContent=report.text;
 $('#weekly-copy').onclick=async()=>{try{await navigator.clipboard.writeText(report.text);$('#weekly-status').textContent='Resumen copiado. Puedes pegarlo en ChatGPT para analizarlo.';}catch{$('#weekly-status').textContent='No se pudo copiar automáticamente. Usa la descarga.';}};
 $('#weekly-download').onclick=()=>{const url=URL.createObjectURL(new Blob([report.text],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`nutricion-semana-${report.days[0]}-a-${report.days[6]}.md`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
}
function chart(){return '<div id="weight-chart"></div>';}
function render(){weightChart.unmount();page=location.hash.slice(1);if(!pages[page])page='hoy';$('main').classList.toggle('diary-view',page==='hoy');if(cloud.configured&&(!connected||syncError)){page='perfil';history.replaceState(null,'','#perfil');}$('nav').innerHTML=Object.entries(pages).map(([k,[icon,n]])=>`<a href="#${k}" aria-label="${n}" title="${n}" ${k===page?'aria-current="page"':''} class="${k===page?'active':''}"><span class="nav-icon" aria-hidden="true">${navIcon(k)}</span><span class="nav-label">${n}</span></a>`).join('');$('#title').textContent=pages[page][1];$('#day-navigation').hidden=page!=='hoy';$('#today-button').setAttribute('aria-pressed',String(date===today()));$('#diary-date').hidden=page!=='hoy';$('#diary-date').textContent=page==='hoy'?new Date(date+'T12:00:00Z').toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}):'';if(renderGate())return;if(page==='resumen'){renderWeeklyReport();return;}if(page==='recetas'){recipeUI.render($('#content'));return;}if(page==='calendario'){plannerUI.render($('#content'),date);return;}const t=totals(dayEntries()),weekly=rollingNutritionAverage(),fortnightly=rollingNutritionAverage(date,14),targets=targetsForDay(state,date),calStatus=targetStatus(t.kcal,targets.goal,dayEntries().length>0),exercise=exerciseSummary(state.activities.filter(a=>a.date===date&&!a.planned));let html='';
if(page==='hoy')html=`<section class="card hero daily-summary status-${calStatus.kind} ${[t.kcal,t.p,t.c,t.f].every(v=>v===0)?'is-empty':''}" aria-label="Resumen diario"><div class="calorie-summary"><span class="eyebrow">Calorías del día</span><div class="big">${Math.round(t.kcal)} <small>/ ${targets.goal} kcal</small></div>${rollingAverageLabels('kcal','kcal',weekly,fortnightly)}${statusBadge(t.kcal,targets.goal,dayEntries().length>0,'kcal')}</div>${stats()}<div class="summary-footer"><div class="hero-actions"><button id="add-main">+ Registrar comida</button><button id="add-activity">+ Registrar actividad</button></div><div class="exercise-energy"><span>Actividad extra</span><strong id="exercise-energy">≈ ${exercise.kcal} kcal</strong><small>Orientativo · no modifica el objetivo${exercise.missing?' · '+exercise.missing+' sin estimar':''}</small></div></div></section><div class="split diary-content">${meals()}<div><div class="card"><h2>Evolución del peso</h2>${chart()}<p><a href="#evolucion">Registrar peso →</a></p></div></div></div>${activityMarkup()}${adherenceMarkup()}`;
if(page==='alimentacion')html=`<p class="sub">Registro de alimentos y cantidades.</p>${stats()}${meals()}<div class="card"><h2>Biblioteca de alimentos</h2><p class="catalog-info">${foods.length} alimentos básicos orientativos y ${state.custom.length} alimentos propios. Cantidades por 100 g; comprueba etiquetas y distingue alimentos crudos y cocinados. Los básicos no constituyen todavía un catálogo certificado de USDA. La búsqueda online utiliza Open Food Facts, cuyos datos pueden estar incompletos.</p><button id="add-main" class="primary">Explorar y añadir alimentos</button></div>`;
if(page==='evolucion')html=`<p class="sub">Historial de peso y medidas corporales.</p><div class="card"><h2>Tendencia de peso</h2>${chart()}</div><div class="card"><h2>Importar historial RENPHO</h2><p class="catalog-info">Añade el CSV exportado en kg. Se conservan todas las medidas con su hora local original, sin reemplazar registros existentes. Los valores de composición corporal son estimaciones de la báscula y no modifican los objetivos automáticamente.</p><input type="file" id="renpho-file" accept=".csv,text/csv" aria-label="CSV de RENPHO"><div id="renpho-preview" role="status"></div></div><div class="card"><h2>Registrar peso y medidas</h2><p class="catalog-info">El porcentaje de grasa de una báscula es una estimación sensible a hidratación y condiciones de medida. Compara tendencias en condiciones similares. La masa libre de grasa calculada incluye agua, huesos y órganos; no equivale a masa muscular ni modifica automáticamente tus objetivos.</p><form id="weight-form" class="fields">${field('Peso (kg)','weight','','number','required min="20" max="400" step="0.01" inputmode="decimal"')}${field('Grasa corporal estimada (%, opcional)','bodyFat','','number','min="3" max="65" step="0.01" inputmode="decimal"')}${['Cintura','Cadera','Pecho','Brazo','Muslo'].map((n,i)=>field(n+' (cm)',['waist','hip','chest','arm','thigh'][i],'','number','min="1" max="300" step="0.01" inputmode="decimal"')).join('')}<button class="primary">Guardar registro del día</button></form></div><div class="card"><h2>Historial</h2><div class="weight-history-mobile">${[...state.weights].sort((a,b)=>b.date.localeCompare(a.date)).map(w=>`<article class="weight-history-item"><div class="weight-history-heading"><div><strong>${esc(w.date)}</strong>${w.time?'<small> · '+esc(w.time)+'</small>':''}${w.source==='renpho'?'<small> · RENPHO</small>':''}</div><strong>${esc(w.weight)} kg</strong></div><div class="weight-history-details"><span>Grasa: ${Number.isFinite(w.bodyFat)?esc(w.bodyFat)+' %':'—'}</span><span>Cintura: ${w.waist??'—'} cm</span><span>Cadera: ${w.hip??'—'} cm</span><span>Pecho: ${w.chest??'—'} cm</span><span>Brazo: ${w.arm??'—'} cm</span><span>Muslo: ${w.thigh??'—'} cm</span></div><div class="weight-history-actions"><button type="button" data-weight-edit="${esc(w.id||w.date)}">Editar</button><button type="button" data-weight-delete="${esc(w.id||w.date)}">Eliminar</button></div></article>`).join('')}</div><div class="weight-history-desktop" style="overflow:auto"><table><thead><tr><th>Fecha</th><th>Peso</th><th>Grasa estimada</th><th>Masa libre de grasa</th><th>Cintura</th><th>Cadera</th><th>Pecho</th><th>Brazo</th><th>Muslo</th><th></th></tr></thead><tbody>${[...state.weights].sort((a,b)=>b.date.localeCompare(a.date)).map(w=>`<tr><td>${esc(w.date)}${w.time?'<br><small>'+esc(w.time)+'</small>':''}${w.source==='renpho'?'<br><small>RENPHO</small>':''}</td><td>${w.weight} kg</td><td>${Number.isFinite(w.bodyFat)?w.bodyFat+' %':'—'}</td><td>${Number.isFinite(w.fatFreeMass)?w.fatFreeMass+' kg':Number.isFinite(w.bodyFat)?(w.weight*(1-w.bodyFat/100)).toFixed(1)+' kg':'—'}</td><td>${w.waist||'—'}</td><td>${w.hip||'—'}</td><td>${w.chest||'—'}</td><td>${w.arm||'—'}</td><td>${w.thigh||'—'}</td><td>${w.renphoMetrics?'<details><summary>Medidas RENPHO</summary><dl>'+Object.entries(w.renphoMetrics).filter(([,v])=>v!==null).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></details>':''}<button type="button" data-weight-edit="${esc(w.id||w.date)}">Editar</button> <button type="button" data-weight-delete="${esc(w.id||w.date)}">Eliminar</button></td></tr>`).join('')}</tbody></table></div>${!state.weights.length?'<p class="empty">Sin registros.</p>':''}</div>`;
if(page==='actividad')html=`<p class="sub">Registro de actividad y gasto extra orientativo. Las calorías ingeridas y los objetivos no se modifican.</p>${activityMarkup()}`;
if(page==='perfil')html=`<p class="sub">Datos personales y objetivos nutricionales.</p>${predictorMarkup(state.profile,dailyWeights(state.weights).filter(w=>w.date<=today()).at(-1)?.weight)}<div id="profile-timeline">${weightTimelineMarkup(state.profile.predictor,state.profile.goal)}</div><div class="card"><h2>Datos y objetivos</h2><p class="catalog-info">Nombre, altura y sexo de la ecuación quedan de solo lectura al guardarse. Edad, registros y objetivos siguen editables.</p><p class="catalog-info">Campos vinculados: las calorías escalan todos los macros; un macro conserva las calorías y reparte el resto entre los otros dos. Pulsa Guardar perfil para confirmar.</p><form id="profile-form" class="fields">${field('Nombre','name',state.profile.name,'text','maxlength="50"')}${field('Altura (cm, opcional)','height',state.profile.height||'','number','min="80" max="250"')}${field('Edad (opcional)','age',state.profile.age||'','number','min="18" max="110"')}${field('Objetivo diario (kcal)','goal',state.profile.goal,'number','required min="800" max="10000"')}${field('Proteínas (g)','protein',state.profile.protein,'number','required min="1" max="1000" step="0.1"')}${field('Hidratos (g)','carbs',state.profile.carbs,'number','required min="1" max="2000" step="0.1"')}${field('Grasas (g)','fat',state.profile.fat,'number','required min="1" max="1000" step="0.1"')}<button class="primary">Guardar perfil</button></form><p class="catalog-info">Los objetivos iniciales son ejemplos editables, no una recomendación personalizada. Ajusta los tuyos con un profesional si lo necesitas.</p></div><div class="card"><h2>Copias de seguridad</h2><p class="sub">${cloud.configured?'Se guardan en tu base de datos privada.':'Se guardan solo en este navegador y dispositivo.'} Exporta copias con frecuencia: ${cloud.configured?'los cambios se guardan en el servidor.':'borrar los datos del navegador elimina tus registros.'} La importación reemplaza todos los datos actuales.</p><button id="export" class="primary">Exportar copia JSON</button> <button id="import">Importar copia JSON</button><input type="file" id="import-file" accept="application/json" hidden><hr><h3>Importar diario de FatSecret</h3><p class="catalog-info">Selecciona el CSV detallado de alimentos. Se añadirá al historial sin reemplazarlo. Reimportar el mismo registro no lo duplica. Las cantidades sin peso se conservan como raciones.</p><input type="file" id="fatsecret-file" accept=".csv,text/csv" aria-label="CSV detallado de FatSecret"><div id="fatsecret-preview" role="status"></div><p class="catalog-info">La búsqueda online envía el texto buscado a Open Food Facts. ${cloud.configured?'Tu perfil y tus registros se guardan en tu base de datos privada.':'Tus registros y tu perfil permanecen en el dispositivo.'}</p></div>`;
if(page==='perfil')html+=cloud.configured?'<section class="card" id="account-panel"><h2>Cuenta y almacenamiento</h2><p>Base de datos conectada · guardado remoto.</p><button id="cloud-refresh">Actualizar datos</button> <button id="logout">Cerrar sesión</button><p id="account-status" role="status"></p></section>':'<section class="card" id="account-panel"><h2>Almacenamiento</h2><p>Modo local: falta conectar la base de datos.</p></section>';
$('#content').innerHTML=html;if($('#weight-chart'))weightChart.mount($('#weight-chart'),state.weights,state.profile.predictor?.input?.objective==='lose'?state.profile.predictor.input.targetWeight:null);bind();if($('#account-status'))$('#account-status').textContent=sessionNotice;}
function openFood(m='Desayuno',destination='diary'){foodDestination=destination;foodSelection=[];$('#food-dialog h2').textContent=destination==='recipe'?'Añadir ingrediente':destination==='plan'?'Programar comida · '+planDate:'Añadir alimento';$('#meal-select').closest('label').hidden=destination==='recipe';meal=m;$('#meal-select').value=m;$('#search').value='';showResults();renderFoodSelection();renderMealPresets();$('#food-dialog').showModal();}
function catalogFoods(){return [...state.custom,...foods,...(foodDestination!=='recipe'?recipeFoods(state.recipes||[]):[])];}
function showResults(list){
 dialogFoodList=list||null;
 const query=$('#search').value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
 const suggestions=!list&&!query&&foodDestination!=='recipe'?frequentFoods(state.entries,meal):[];
 const keys=new Set(suggestions.map(x=>foodKey(x.food)));
 results=list||[...suggestions.map(x=>({...x.food,suggestedAmount:x.amount,usageCount:x.count})),...catalogFoods().filter(f=>!keys.has(foodKey(f))&&f.name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().includes(query))];
 $('#results').innerHTML=(suggestions.length?`<h3>Frecuentes en ${esc(meal)} · ${suggestions.length}</h3>`:!query&&!list&&foodDestination!=='recipe'?'<p class="catalog-info">Sin historial para esta comida. Se muestra el catálogo.</p>':'')+results.slice(0,60).map((f,i)=>`<div class="result"><div><p>${esc(f.name)}</p><small>${Math.round(f.kcal)} kcal · P ${Math.round(f.p*100)/100} · HC ${Math.round(f.c*100)/100} · G ${Math.round(f.f*100)/100} / ${f.basis==='portion'?'ración de referencia':'100 g'}<br>${f.basis==='portion'?esc(f.portionLabel)+'<br>':''}${esc(f.source||'Alimento propio')}${f.usageCount?' · '+f.usageCount+' registros en '+esc(meal):''}</small></div><label>${f.basis==='portion'?'Raciones':'Gramos'}<input id="grams-${i}" type="number" min="0.1" step="0.1" max="10000" value="${f.suggestedAmount??(f.basis==='portion'?1:100)}" aria-label="Cantidad de ${esc(f.name)}"></label><button data-result="${i}" aria-label="Añadir ${esc(f.name)}">+</button></div>`).join('')||'<p class="empty">No hay resultados. Prueba online o crea tu alimento.</p>';
 $('#results').querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>{const i=+b.dataset.result,input=$('#grams-'+i);if(!input.checkValidity()){input.reportValidity();return;}const {suggestedAmount,usageCount,...food}=results[i];foodSelection.push({food:structuredClone(food),amount:Number(input.value)});renderFoodSelection();});
}
async function saveMealPreset(entries,targetMeal){
 const name=prompt('Nombre de la comida guardada (preset)',targetMeal+' habitual');if(name===null)return false;
 let preset;try{preset=makeMealPreset(name,targetMeal,entries);}catch(error){if($('#food-dialog').open&&$('#selection-status'))$('#selection-status').textContent=error.message;else toast(error.message);return false;}
 const existing=(state.presets||[]).find(p=>p.meal===targetMeal&&p.name.toLocaleLowerCase()===preset.name.toLocaleLowerCase());
 if(existing){if(!confirm('Ya existe un preset con este nombre y comida. ¿Actualizar sus alimentos y cantidades?'))return false;preset.id=existing.id;}
 state.presets=[...(state.presets||[]).filter(p=>p.id!==preset.id),preset];return save();
}
function renderMealPresets(){
 const panel=$('#meal-presets'),presets=[...(state.presets||[])].sort((a,b)=>Number(b.meal===meal)-Number(a.meal===meal)||a.name.localeCompare(b.name));
 panel.hidden=!presets.length;if(!presets.length){panel.innerHTML='';return;}
 panel.innerHTML=`<h3>Comidas guardadas</h3><label>Comida guardada<select id="preset-select">${presets.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.meal)} · ${p.items.length} alimentos · ${Math.round(presetTotals(p).kcal)} kcal</option>`).join('')}</select></label><p class="catalog-info">Carga los alimentos por separado en la selección. Puedes cambiar cantidades o quitar alimentos antes de confirmar. No se añade nada al diario hasta confirmar.</p><div class="search-actions"><button id="load-meal-preset">Cargar comida</button><button id="delete-meal-preset" class="danger">Eliminar</button></div><p id="preset-status" role="status"></p>`;
 $('#load-meal-preset').onclick=()=>{const preset=(state.presets||[]).find(p=>p.id===$('#preset-select').value);if(!preset)return;foodSelection.push(...presetSelection(preset));renderFoodSelection();$('#preset-status').textContent=`${preset.items.length} alimentos añadidos a la selección. Se mantienen los alimentos que ya habías seleccionado.`;};
 $('#delete-meal-preset').onclick=async()=>{const id=$('#preset-select').value;if(!confirm('¿Eliminar este preset? Los registros del diario y la selección actual se conservarán.'))return;state.presets=(state.presets||[]).filter(p=>p.id!==id);if(!await save())return;renderMealPresets();};
}
function renderFoodSelection(){
 const existing=foodDestination==='diary'?state.entries.filter(e=>e.date===date&&e.meal===meal):[];
 const nutrition=items=>totals(items);
 const selectedEntries=foodSelection.filter(i=>Number.isFinite(i.amount)&&i.amount>0).map(i=>withAmount({food:i.food},i.amount));
 const pendingTotals=nutrition(selectedEntries),combinedTotals=nutrition([...existing,...selectedEntries]);
 const macroLine=t=>`${Math.round(t.kcal)} kcal · P ${Math.round(t.p*10)/10} g · HC ${Math.round(t.c*10)/10} g · G ${Math.round(t.f*10)/10} g`;
 $('#food-selection').innerHTML=`<h3>Selección · ${foodSelection.length} alimentos</h3>${foodSelection.length?`<div class="selection-items">${foodSelection.map((item,i)=>`<div class="food-row"><span>${esc(item.food.name)}</span><label>${item.food.basis==='portion'?'Raciones':'Gramos'}<input data-selection-amount="${i}" type="number" min="0.1" step="0.1" max="10000" value="${item.amount}" style="width:90px"></label><button data-remove-selection="${i}" aria-label="Quitar selección ${i+1}">×</button></div>`).join('')}</div>`:'<p class="empty">Añade alimentos con el botón +. Puedes seguir buscando sin cerrar esta ventana.</p>'}${existing.length?`<div class="selection-existing"><h4>Ya registrados en ${esc(meal)} · ${existing.length}</h4>${existing.map(e=>`<div class="food-row"><span>${esc(e.food.name)}</span><small>${esc(e.quantityLabel||(e.grams+' g'))} · ${Math.round(entryNutrients(e).kcal)} kcal</small></div>`).join('')}</div>`:''}<div class="selection-nutrition" aria-live="polite"><small>Selección: <span id="selection-macros">${macroLine(pendingTotals)}</span></small>${existing.length?`<small>Total de la comida: <span id="selection-meal-macros">${macroLine(combinedTotals)}</span></small>`:''}</div><p>${foodDestination==='recipe'?'Se añadirán al borrador de la receta.':`${foodDestination==='plan'?'Planificación · '+esc(planDate):'Diario · '+date} · ${esc(meal)}`}</p><p id="selection-status" role="alert"></p><button id="confirm-foods" class="primary" ${foodSelection.length?'':'disabled'}>Confirmar selección</button>${foodSelection.length?'<button id="save-selection-preset" type="button">Guardar selección como preset</button>':''}`;
 $('#food-selection').querySelectorAll('[data-remove-selection]').forEach(b=>b.onclick=()=>{foodSelection.splice(Number(b.dataset.removeSelection),1);renderFoodSelection();});
 const updateSelectionMacros=()=>{
  const selected=foodSelection.filter(i=>Number.isFinite(i.amount)&&i.amount>0).map(i=>withAmount({food:i.food},i.amount));
  $('#selection-macros').textContent=macroLine(totals(selected));
  if($('#selection-meal-macros'))$('#selection-meal-macros').textContent=macroLine(totals([...existing,...selected]));
 };
 $('#food-selection').querySelectorAll('[data-selection-amount]').forEach(input=>input.oninput=()=>{foodSelection[Number(input.dataset.selectionAmount)].amount=Number(input.value);updateSelectionMacros();});
 if($('#save-selection-preset'))$('#save-selection-preset').onclick=async()=>{
  for(const input of $('#food-selection').querySelectorAll('input'))if(!input.checkValidity()){input.reportValidity();return;}
  const entries=foodSelection.map(i=>withAmount({food:i.food},i.amount));if(!await saveMealPreset(entries,meal))return;renderMealPresets();$('#preset-status').textContent='Preset guardado. Los alimentos siguen en la selección; todavía no se han registrado.';
 };
 $('#confirm-foods').onclick=async()=>{
  if(!foodSelection.length)return;
  for(const input of $('#food-selection').querySelectorAll('input'))if(!input.checkValidity()){input.reportValidity();return;}
  $('#confirm-foods').disabled=true;
  if(foodDestination==='recipe'){for(const item of foodSelection)recipeUI.addIngredient(item.food,item.amount);}
  else{
   const entries=foodSelection.map(item=>withAmount({id:crypto.randomUUID(),date:foodDestination==='plan'?planDate:date,meal,food:structuredClone(item.food)},item.amount));
   if(foodDestination==='plan')state.plans=[...(state.plans||[]),...entries];else state.entries.push(...entries);
   if(!await save())return;
  }
  foodSelection=[];$('#food-dialog').close();render();toast(foodDestination==='recipe'?'Ingredientes añadidos al borrador':foodDestination==='plan'?'Comidas programadas':'Alimentos registrados');
 };
}
function bind(){
if($('#add-activity'))$('#add-activity').onclick=()=>{activityOpen=true;$('#activity-details').open=true;$('#activity-details').scrollIntoView({behavior:'smooth',block:'center'});$('#activity-form [name=type]').focus();};
if($('#adherence-range'))$('#adherence-range').onchange=e=>{adherenceRange=Number(e.target.value);render();};
if($('#review-day'))$('#review-day').onclick=async()=>{const reviews=state.dayReviews||[],existing=reviews.some(r=>r.date===date);state.dayReviews=reviews.filter(r=>r.date!==date);if(!existing)state.dayReviews.push({date,targets:Object.fromEntries(TARGET_KEYS.map(k=>[k,state.profile[k]]))});if(!await save())return;render();};

if($('#renpho-file'))$('#renpho-file').onchange=async e=>{
 const panel=$('#renpho-preview');panel.textContent='Leyendo medidas…';
 try{const file=e.target.files[0];if(!file){panel.textContent='';return;}if(file.size>10e6)throw Error('El CSV supera 10 MB.');const records=parseRenphoCSV(await file.text()),preview=mergeRenpho(state.weights,records);
 panel.innerHTML=`<p>${records.length} medidas · ${esc(records[0].date)} a ${esc(records.at(-1).date)}. ${preview.added} nuevas; ${preview.skipped} ya importadas.</p><p class="catalog-info">Se conservan las medidas repetidas en un mismo día y los campos adicionales de composición corporal. La hora se mantiene como figura en el informe, sin convertir su zona horaria.</p><button id="renpho-confirm" class="primary">Confirmar importación RENPHO</button>`;
 $('#renpho-confirm').onclick=async()=>{const merged=mergeRenpho(state.weights,records);if(!merged.added){panel.textContent='Todas las medidas ya estaban importadas.';return;}state.weights=merged.weights;if(!await save())return;render();$('#renpho-preview').textContent=`Importación guardada: ${merged.added} medidas añadidas; ${merged.skipped} duplicados omitidos.`;};
 }catch(error){panel.textContent=error.message;}
};

 document.querySelectorAll('[data-save-preset]').forEach(b=>b.onclick=async()=>{const m=b.dataset.savePreset,entries=dayEntries().filter(e=>e.meal===m);if(!entries.length)return;if(!await saveMealPreset(entries,m))return;render();toast('Comida guardada como preset');});

document.querySelectorAll('[data-log-plan]').forEach(b=>b.onclick=async()=>{
 const plan=(state.plans||[]).find(p=>p.id===b.dataset.logPlan);if(!plan||state.entries.some(e=>e.planId===plan.id))return;
 const input=[...document.querySelectorAll('[data-pending-amount]')].find(el=>el.dataset.pendingAmount===plan.id);if(!input.checkValidity()){input.reportValidity();return;}
 const adjusted=withAmount(plan,Number(input.value));state.plans=state.plans.map(p=>p.id===plan.id?adjusted:p);state.entries.push({...structuredClone(adjusted),id:crypto.randomUUID(),planId:plan.id});if(!await save())return;render();toast('Comida planificada registrada');
});

if($('#logout')){$('#logout').onclick=async()=>{let notice='Sesión cerrada.';try{await cloud.logout();}catch{notice='Sesión cerrada en este dispositivo. No se pudo confirmar la revocación en el servidor.';}finally{connected=false;state=initial();recipeUI.reset();sessionNotice=notice;render();}};$('#cloud-refresh').onclick=async()=>{try{await loadCloud();sessionNotice='Datos actualizados.';}catch(e){sessionNotice=e.message;}if($('#account-status'))$('#account-status').textContent=sessionNotice;};}
document.querySelectorAll('[data-copy-meal]').forEach(button=>button.onclick=()=>{
 const sourceMeal=button.dataset.copyMeal;
 const source=state.entries.filter(e=>e.date===date&&e.meal===sourceMeal);
 if(!source.length)return;
 const dialog=document.createElement('dialog');dialog.className='copy-meal-dialog';
 dialog.innerHTML=`<form class="fields"><h3>Copiar ${esc(sourceMeal)}</h3><p>${source.length} alimentos · ${Math.round(totals(source).kcal)} kcal</p><label>Fecha de destino<input name="destination" type="date" required value="${today()}"></label><label>Comida de destino<select name="meal">${['Desayuno','Comida','Cena','Tentempiés'].map(m=>`<option value="${m}" ${m===sourceMeal?'selected':''}>${m}</option>`).join('')}</select></label><p class="catalog-info">Se copiarán los alimentos con sus cantidades. Los registros originales se conservarán.</p><div class="search-actions"><button type="button" data-cancel-copy>Cancelar</button><button type="submit" class="primary">Copiar comida</button></div><p data-copy-error role="alert"></p></form>`;
 document.body.append(dialog);
 const close=()=>{dialog.close();dialog.remove();};
 dialog.querySelector('[data-cancel-copy]').onclick=close;
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.querySelector('form').onsubmit=async event=>{
  event.preventDefault();
  const data=new FormData(event.currentTarget),destination=String(data.get('destination')||''),destinationMeal=String(data.get('meal')||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(destination)||!['Desayuno','Comida','Cena','Tentempiés'].includes(destinationMeal))return;
  const copies=source.map(e=>({...structuredClone(e),id:crypto.randomUUID(),date:destination,meal:destinationMeal,planId:undefined}));
  state.entries.push(...copies);
  if(!await save()){state.entries.splice(-copies.length);dialog.querySelector('[data-copy-error]').textContent='No se pudo guardar la copia.';return;}
  close();render();toast(`Comida copiada a ${destination}`);
 };
 dialog.showModal();
});
document.querySelectorAll('[data-meal]').forEach(b=>b.onclick=()=>openFood(b.dataset.meal));if($('#add-main'))$('#add-main').onclick=()=>openFood();document.querySelectorAll('[data-edit-entry]').forEach(button=>button.onclick=()=>{
 const entry=state.entries.find(e=>e.id===button.dataset.editEntry);if(!entry)return;
 const amount=entry.food.basis==='portion'?entry.servings:entry.grams;
 const editor=document.createElement('form');editor.className='diary-inline-editor';
 editor.innerHTML='<label>'+ (entry.food.basis==='portion'?'Raciones':'Gramos')+'<input type="number" inputmode="decimal" min="0.1" max="10000" step="0.1" required aria-label="Nueva cantidad"></label><button type="submit">Guardar</button><button type="button" data-cancel-edit>Cancelar</button>';
 const input=editor.querySelector('input');input.value=amount;
 const row=button.closest('.food-row');row.insertAdjacentElement('afterend',editor);button.disabled=true;
 editor.querySelector('[data-cancel-edit]').onclick=()=>{editor.remove();button.disabled=false;};
 editor.onsubmit=async event=>{event.preventDefault();if(!input.reportValidity())return;const value=Number(input.value.replace?.(',','.')??input.value);if(!Number.isFinite(value)||value<=0||value>10000)return;
 const updated=withAmount(entry,value);state.entries=state.entries.map(e=>e.id===entry.id?updated:e);
 if(!await save())return;render();toast('Cantidad actualizada');
 };
 input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();editor.requestSubmit();}});
 input.focus();input.select();
});
document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{state.entries=state.entries.filter(e=>e.id!==b.dataset.delete);if(!await save())return;render();});document.querySelectorAll('[data-weight-edit]').forEach(b=>b.onclick=()=>{
 const record=state.weights.find(w=>(w.id||w.date)===b.dataset.weightEdit);if(!record)return;
 const dialog=document.createElement('dialog');dialog.className='weight-edit-dialog';
 const fields=[['weight','Peso (kg)',20,400],['bodyFat','Grasa corporal (%)',3,65],['waist','Cintura (cm)',1,300],['hip','Cadera (cm)',1,300],['chest','Pecho (cm)',1,300],['arm','Brazo (cm)',1,300],['thigh','Muslo (cm)',1,300]];
 dialog.innerHTML=`<form method="dialog" class="fields weight-edit-form"><h2>Editar medición</h2><label>Fecha<input name="date" type="date" required value="${esc(record.date)}"></label>${record.time?`<label>Hora<input name="time" type="time" step="1" required value="${esc(record.time)}"></label>`:''}${fields.map(([key,label,min,max])=>`<label>${label}<input name="${key}" type="text" inputmode="text" autocomplete="off" data-min="${min}" data-max="${max}" ${key==='weight'?'required':''} value="${esc(record[key]??'')}"></label>`).join('')}<div class="weight-edit-actions"><button type="button" data-cancel>Cancelar</button><button type="submit" class="primary">Guardar cambios</button></div><p class="catalog-info">Se conserva el origen y la información adicional de la medición. Los campos vacíos se guardan sin valor.</p></form>`;
 document.body.append(dialog);
 const close=()=>{dialog.close();dialog.remove();};dialog.addEventListener('close',()=>dialog.remove());
 dialog.querySelector('[data-cancel]').onclick=close;
 dialog.querySelector('form').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget;if(!form.reportValidity())return;
  const data=new FormData(form),dateValue=String(data.get('date')),timeValue=data.has('time')?String(data.get('time')):record.time;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)){toast('Fecha no válida');return;}
  const updated={...record,date:dateValue,...(record.time?{time:timeValue}:{})};
  for(const [key,label,min,max] of fields){const raw=String(data.get(key)??'').trim().replace(',','.');const value=raw===''?null:Number(raw);if((key==='weight'&&value===null)||(raw!==''&&(!/^[0-9]+(?:\.[0-9]+)?$/.test(raw)||!Number.isFinite(value)||value<min||value>max))){const input=form.elements[key];input.setCustomValidity('Introduce un valor válido entre '+min+' y '+max+' (puedes usar coma o punto).');input.reportValidity();input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});return;}updated[key]=value;}
  if(record.source==='renpho'&&(updated.weight!==record.weight||updated.bodyFat!==record.bodyFat)){updated.fatFreeMass=null;updated.importKey=undefined;}
  const idx=state.weights.indexOf(record);if(idx<0)return;state.weights[idx]=updated;
  if(!await save()){state.weights[idx]=record;return;}close();render();toast('Medición actualizada');
 };
 dialog.showModal();
});
document.querySelectorAll('[data-weight-delete]').forEach(b=>b.onclick=async()=>{state.weights=state.weights.filter(w=>(w.id||w.date)!==b.dataset.weightDelete);if(!await save())return;render();});document.querySelectorAll('[data-activity-delete]').forEach(b=>b.onclick=async()=>{state.activities=state.activities.filter(a=>a.id!==b.dataset.activityDelete);if(!await save())return;render();});
const fixed=fixedProfile(state.profile);
for(const form of [$('#profile-form'),$('#predictor-form')].filter(Boolean))for(const [key,value] of Object.entries(fixed)){
 const control=form.elements.namedItem(key);if(value!==null&&control){control.value=value;if(control.tagName==='SELECT')control.disabled=true;else control.readOnly=true;control.setAttribute('aria-readonly','true');}
}
if($('#profile-form'))bindTargetEditor($('#profile-form'),state.profile,t=>{$('#profile-timeline').innerHTML=weightTimelineMarkup(state.profile.predictor,t.goal);});
if($('#predictor-form')){
 const form=$('#predictor-form');const updateOptions=()=>{
  const custom=form.elements.activity.value==='custom',losing=form.elements.objective.value==='lose',byWeight=losing&&form.elements.lossMode.value==='weight';
  for(const [id,name,visible] of [['activity-factor-label','activityFactor',custom],['loss-mode-label','lossMode',losing],['target-weight-label','targetWeight',byWeight],['pace-label','pace',byWeight],['deficit-label','deficitPercent',losing&&!byWeight]]){$('#'+id).hidden=!visible;form.elements[name].disabled=!visible;}
 };
 form.elements.activity.onchange=updateOptions;form.elements.objective.onchange=updateOptions;form.elements.lossMode.onchange=updateOptions;updateOptions();
 $('#predictor-form').onsubmit=e=>{
 e.preventDefault();const v=formValues(e.target);let prediction;
 try{prediction=predictTargets({...v,weight:Number(v.weight),height:Number(v.height),age:Number(v.age),...(fixed.height!==null?{height:fixed.height}:{}),...(fixed.sex!==null?{sex:fixed.sex}:{}),excluded:!!v.excluded});}
 catch(error){$('#prediction').textContent=error.message;return;}
 $('#prediction').innerHTML=`<div class="card tip" style="margin-top:20px"><h3>Resultado del cálculo</h3><p>Reposo estimado: ${prediction.resting} kcal · Mantenimiento estimado: ${prediction.maintenance} kcal/día.</p><p class="target-summary"><strong>${prediction.goal} kcal/día</strong> · Proteínas ${prediction.protein} g · Hidratos ${prediction.carbs} g · Grasas ${prediction.fat} g.</p><p class="catalog-info">Actividad ×${prediction.factor}; ajuste inicial ${prediction.adjustment} kcal. Proteína inicial ${prediction.proteinRatio} g/kg. Estimación aproximada: no es una medición. Los macros pueden diferir unos pocos kcal por redondeo.</p><p class="catalog-info">Ajusta calorías o cualquier macro antes de aplicar. El resto se recalcula manteniendo el total.</p><div id="preview-timeline">${weightTimelineMarkup(prediction)}</div><form id="target-preview" class="fields">${targetEditorFields(prediction)}<button id="apply-prediction" type="submit" class="primary">Aplicar estos objetivos</button></form></div>`;
 const editedTargets=bindTargetEditor($('#target-preview'),prediction,t=>{$('#preview-timeline').innerHTML=weightTimelineMarkup(prediction,t.goal);});
 $('#target-preview').onsubmit=async e=>{e.preventDefault();state.profile={...state.profile,...editedTargets(),height:prediction.input.height,sex:prediction.input.sex,age:prediction.input.age,predictor:{...prediction,appliedTargets:editedTargets(),createdAt:new Date().toISOString()}};if(!await save())return;render();toast('Objetivos calculados y guardados');};
};
}
if($('#profile-form'))$('#profile-form').onsubmit=async e=>{e.preventDefault();const v=formValues(e.target);state.profile=mergeProfile(state.profile,{...v,...Object.fromEntries(['goal','protein','carbs','fat','height','age'].map(k=>[k,v[k]?Number(v[k]):null]))});if(!await save())return;render();toast('Perfil actualizado');};
if($('#weight-form'))$('#weight-form').onsubmit=async e=>{e.preventDefault();const v=formValues(e.target);state.weights=state.weights.filter(w=>w.date!==date||w.source==='renpho');state.weights.push({date,...Object.fromEntries(Object.entries(v).map(([k,v])=>[k,v?Number(v):null]))});if(!await save())return;render();toast('Registro guardado');};
if($('#activity-form')){
 const form=$('#activity-form'),updatePreview=()=>{const known=['Correr','Escalada'].includes(form.elements.type.value);if(!known){const raw=form.elements.customKcal.value;$('#exercise-preview').textContent=raw!==''&&Number.isFinite(Number(raw))?'≈ '+Number(raw)+' kcal adicionales introducidas manualmente. No modifica el objetivo de comida.':'Puedes introducir kcal estimadas o dejar el campo vacío.';return;}try{const estimate=estimateExercise({type:form.elements.type.value,variant:form.elements.variant.value,weight:Number(form.elements.exerciseWeight.value),minutes:Number(form.elements.minutes.value)});$('#exercise-preview').textContent=`≈ ${estimate.kcal} kcal extra sobre reposo (${estimate.met} MET). Orientativo, sin modificar el presupuesto de comida.`;}catch(e){$('#exercise-preview').textContent=e.message;}};
 const updateType=()=>{const type=form.elements.type.value,known=['Correr','Escalada'].includes(type);$('#sport-variant-label').hidden=!known;$('#sport-weight-label').hidden=!known;$('#custom-energy-label').hidden=known;form.elements.customKcal.disabled=known;form.elements.variant.disabled=!known;form.elements.exerciseWeight.disabled=!known;form.elements.exerciseWeight.required=known;form.elements.variant.innerHTML=Object.entries(SPORT_OPTIONS).filter(([,v])=>v.type===type).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join('');updatePreview();};
 $('#activity-preset').onchange=e=>{const preset=(state.activityPresets||[]).find(p=>p.id===e.target.value);if(!preset)return;form.elements.type.value=preset.type;updateType();if(preset.variant)form.elements.variant.value=preset.variant;form.elements.minutes.value=preset.minutes;form.elements.notes.value=preset.notes||'';form.elements.steps.value=preset.steps||'';form.elements.customKcal.value=preset.customKcal??'';updatePreview();};
 $('#save-activity-preset').onclick=async()=>{const minutes=Number(form.elements.minutes.value);if(!Number.isFinite(minutes)||minutes<1||minutes>1440)return toast('Introduce minutos activos válidos.');const name=prompt('Nombre del preset de actividad');if(!name?.trim())return;state.activityPresets=[...(state.activityPresets||[]),{id:crypto.randomUUID(),name:name.trim().slice(0,100),type:form.elements.type.value,variant:form.elements.variant.value,minutes,notes:form.elements.notes.value,steps:Number(form.elements.steps.value)||0,customKcal:form.elements.customKcal.value}];if(await save()){render();toast('Preset de actividad guardado');}};
 $('#remove-activity-preset').onclick=async()=>{const id=$('#activity-preset').value;if(!id)return toast('Selecciona un preset.');if(!confirm('¿Eliminar este preset de actividad? Los registros existentes se conservan.'))return;state.activityPresets=(state.activityPresets||[]).filter(p=>p.id!==id);if(await save())render();};
 if($('#daily-steps-form'))$('#daily-steps-form').onsubmit=async e=>{e.preventDefault();const raw=e.currentTarget.elements.dailySteps.value.trim(),n=Number(raw);if(raw!==''&&(!Number.isInteger(n)||n<0||n>200000))return toast('Introduce un total de pasos válido.');state.dailySteps=state.dailySteps||{};if(raw==='')delete state.dailySteps[date];else state.dailySteps[date]=n;if(await save()){render();toast('Pasos diarios guardados');}};
 form.elements.type.onchange=updateType;form.addEventListener('input',updatePreview);updateType();$('#activity-details').ontoggle=e=>{activityOpen=e.target.open;};
 form.onsubmit=async e=>{e.preventDefault();const v=formValues(form);let energyEstimate;try{if(['Correr','Escalada'].includes(v.type))energyEstimate=estimateExercise({type:v.type,variant:v.variant,weight:Number(v.exerciseWeight),minutes:Number(v.minutes)});else if(v.customKcal!==''){const kcal=Number(v.customKcal);if(!Number.isFinite(kcal)||kcal<0||kcal>10000)throw Error('Introduce kcal estimadas válidas (0–10000).');energyEstimate={method:'manual-net-v1',kcal,minutes:Number(v.minutes),label:'Estimación manual'};}}catch(error){$('#exercise-preview').textContent=error.message;return;}state.activities.push({type:v.type,notes:v.notes,id:crypto.randomUUID(),date,minutes:Number(v.minutes),steps:Number(v.steps),...(energyEstimate?{energyEstimate}:{})});if(!await save())return;render();toast('Actividad guardada');};
}
if($('#export'))$('#export').onclick=()=>downloadState();
if($('#fatsecret-file'))$('#fatsecret-file').onchange=async e=>{
 const panel=$('#fatsecret-preview');panel.textContent='Leyendo CSV…';
 try{
  const file=e.target.files[0];if(!file){panel.textContent='';return;}if(file.size>10e6)throw Error('El CSV supera el tamaño máximo de 10 MB.');
  const report=parseFatSecretCSV(await file.text());const preview=mergeFatSecret(state,report);
  panel.innerHTML=`<p>${report.entries.length} registros · ${report.days.length} días (${esc(report.days[0])} a ${esc(report.days.at(-1))}) · ${report.foodNames} nombres de alimentos.</p><p>${preview.added} registros nuevos; ${preview.skipped} ya importados. ${report.portionEntries} registros conservan su ración sin inventar gramos.</p><label><input id="fs-history" type="checkbox" checked style="width:auto"> Añadir historial de comidas</label><label><input id="fs-library" type="checkbox" checked style="width:auto"> Añadir alimentos a mi biblioteca</label><p class="catalog-info">Los nutrientes del informe son los consumidos. Se ignoran los totales y resúmenes para no contar dos veces. Los campos nutricionales ausentes siguen sin dato. La biblioteca toma la primera ficha por nombre y tipo de ración; verifica sus valores antes de reutilizarlos. No se modifican perfil ni objetivos.</p><button id="fs-confirm" class="primary">Confirmar importación de FatSecret</button>`;
  $('#fs-confirm').onclick=async()=>{
   const history=$('#fs-history').checked,library=$('#fs-library').checked;if(!history&&!library)return toast('Selecciona historial o biblioteca.');
   const merged=mergeFatSecret(state,report,{history,library});if(!merged.added&&!merged.foodsAdded){panel.textContent='No hay registros ni alimentos nuevos para añadir.';return;}
   state=merged.state;if(!await save())return;render();$('#fatsecret-preview').textContent=`Importación guardada: ${merged.added} registros y ${merged.foodsAdded} alimentos añadidos; ${merged.skipped} registros duplicados omitidos.`;if(merged.added){const view=document.createElement('button');view.textContent='Ver primer día importado';view.onclick=()=>{date=report.days[0];$('#date').value=date;location.hash='hoy';render();};$('#fatsecret-preview').append(document.createElement('br'),view);}
  };
 }catch(error){panel.textContent=error.message;}
};

if(cloud.configured&&$('#export')){const button=document.createElement('button');button.textContent='Migrar datos antiguos del navegador';$('#export').after(button);button.onclick=async()=>{if(cloud.revision!==0)return toast('La base de datos ya contiene datos. Usa una copia JSON para revisarlos antes de reemplazar.');try{const data=JSON.parse(localStorage.getItem('mi-nutricion'));if(!validBackup(data))throw Error();if(!confirm('¿Copiar los datos antiguos a la base de datos? El original local se conservará.'))return;state=data;if(!await save())return;render();toast('Migración confirmada por el servidor');}catch{toast('No se encontraron datos antiguos válidos.');}};}
if($('#import')){$('#import').onclick=()=>$('#import-file').click();$('#import-file').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>10e6)throw Error();const s=JSON.parse(await file.text());if(!validBackup(s))throw Error();if(!confirm('¿Reemplazar tus datos actuales por esta copia? Exporta antes si quieres conservarlos.'))return;state=s;if(!await save())return;render();toast('Copia importada');}catch{toast('Copia no válida. No se han modificado tus datos.');}};}}
$('#meal-select').onchange=e=>{meal=e.target.value;showResults(dialogFoodList||undefined);renderFoodSelection();renderMealPresets();};
$('#search').oninput=()=>{$('#search-status').textContent='';showResults();};
$('#remote').onclick=async()=>{const q=$('#search').value.trim();if(q.length<3)return toast('Escribe al menos 3 letras.');$('#remote').disabled=true;$('#search-status').textContent='Buscando en Open Food Facts…';try{const u=new URL('https://world.openfoodfacts.org/cgi/search.pl');u.search=new URLSearchParams({search_terms:q,search_simple:1,action:'process',json:1,page_size:25,fields:'code,product_name,nutriments'});const res=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error();const data=await res.json();const list=data.products.filter(p=>p.product_name&&['energy-kcal_100g','proteins_100g','carbohydrates_100g','fat_100g'].every(k=>Number.isFinite(p.nutriments?.[k])&&p.nutriments[k]>=0)).map(p=>({id:p.code,name:p.product_name,kcal:p.nutriments['energy-kcal_100g'],p:p.nutriments.proteins_100g,c:p.nutriments.carbohydrates_100g,f:p.nutriments.fat_100g,source:'Open Food Facts · verificar etiqueta'}));showResults(list);$('#search-status').textContent=`${list.length} productos con información nutricional completa. Datos de Open Food Facts (ODbL).`;}catch{$('#search-status').textContent='No se ha podido conectar. Puedes usar el catálogo local o crear un alimento.';}finally{$('#remote').disabled=false;}};
$('#custom').onclick=async()=>{const name=prompt('Nombre del alimento');if(!name?.trim())return;const values={};for(const [k,n] of [['kcal','Calorías (kcal)'],['p','Proteínas (g)'],['c','Hidratos (g)'],['f','Grasas (g)']]){const raw=prompt(n+' por 100 g');if(raw===null)return;const v=Number(raw.replace(',','.'));if(!raw.trim()||!Number.isFinite(v)||v<0||v>(k==='kcal'?1000:100))return toast('Valor nutricional no válido.');values[k]=v;}state.custom.push({id:crypto.randomUUID(),name:name.trim().slice(0,150),...values,source:'Alimento propio · etiqueta introducida por ti'});if(!await save())return;$('#search').value=name.trim();showResults();};
setupScanner({onFood:async food=>{state.custom.push({id:crypto.randomUUID(),...food,source:'Alimento propio · escáner'});if(!await save())return;$('#search').value=food.name;showResults();},onMessage:()=>{}});
$('#nav-toggle').onclick=()=>{const expanded=document.body.classList.toggle('nav-expanded');$('#nav-toggle').setAttribute('aria-expanded',String(expanded));$('#nav-toggle').setAttribute('aria-label',expanded?'Contraer menú':'Ampliar menú');};
window.addEventListener('hashchange',render);render();
