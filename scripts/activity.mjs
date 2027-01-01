// Run with Node 20+ and a GitHub token in GH_TOKEN. Only public profile totals
// and the calendar are rendered. No personal access token is needed in Actions.
import {writeFile} from 'node:fs/promises'

const query = `query($login:String!, $after:String) {
  user(login:$login) {
    followers { totalCount }
    repositories(first:100, after:$after, privacy:PUBLIC, ownerAffiliations:[OWNER]) {
      totalCount
      nodes { stargazerCount }
      pageInfo { hasNextPage endCursor }
    }
    contributionsCollection {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
  }
}`

async function publicProfile(login) {
  const token = process.env.GH_TOKEN
  if (!token) throw new Error('Set GH_TOKEN to read the public GitHub calendar')
  let after = null, profile, stars = 0, repos = 0
  do {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({query, variables: {login, after}})
    })
    if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status)
    const {data, errors} = await response.json()
    if (errors?.length || !data?.user) throw new Error(errors?.[0]?.message ?? 'Missing profile')
    profile = data.user
    const {nodes, pageInfo} = profile.repositories
    repos += nodes.length
    stars += nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0)
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)
  if (repos !== profile.repositories.totalCount) throw new Error('Incomplete repository list')
  const days = profile.contributionsCollection.contributionCalendar.weeks
    .flatMap(week => week.contributionDays).slice(-365)
  return {days, repos, stars, followers: profile.followers.totalCount}
}

const mono = "ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace"
const num = n => Number(n.toFixed(2))
const fmt = n => n.toLocaleString('en-US')
const dateLabel = (day, long = false) => new Date(day).toLocaleDateString('en-GB', {
  timeZone:'UTC', day:'numeric', month:'short', ...(long ? {year:'numeric'} : {})
})
const label = (x,y,size,text,color='#edfffd',weight=500,attr='') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" ${attr}>${text}</text>`
const caption = (x,y,size,text,color='#8efde0') =>
  label(x,y,size,text,color,700,`font-family="${mono}" letter-spacing="2.4"`)

function summarize({days, repos, stars, followers}) {
  if (days.length !== 365 || ![repos,stars,followers].every(Number.isSafeInteger)) {
    throw new Error('Incomplete calendar or counters')
  }
  let total = 0, active = 0, streak = 0, best = 0, peak = days[0]
  const first = new Date(days[0].date).getUTCDay()
  const weeks = Array(53).fill(0)
  const cells = days.map(({date, contributionCount:count}, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isSafeInteger(count) || count < 0 ||
        Date.parse(date) !== Date.parse(days[0].date) + i*86400000) {
      throw new Error('Inconsistent daily activity')
    }
    total += count
    if (count > 0) active++
    streak = count ? streak + 1 : 0
    best = Math.max(best,streak)
    if (count > peak.contributionCount) peak = days[i]
    const col = Math.floor((first+i)/7), row = (first+i)%7
    weeks[col] += count
    return {date,count,col,row}
  })
  return {repos,stars,followers,active,total,best,cells,weeks,
    max:peak.contributionCount, peak:dateLabel(peak.date), asOf:dateLabel(days.at(-1).date,true)}
}

function panel(w,h,title,desc,body,teal=false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc">
<title id="title">${title}</title><desc id="desc">${desc}</desc>
<defs>
  <linearGradient id="base" x2="1" y2=".7"><stop stop-color="${teal?'#04252c':'#061e2a'}"/><stop offset="1" stop-color="${teal?'#023e3d':'#061420'}"/></linearGradient>
  <radialGradient id="pool" cx=".72" cy=".42" r=".61"><stop stop-color="${teal?'#08c19b':'#0c8eac'}" stop-opacity=".22"/><stop offset="1" stop-color="#023044" stop-opacity="0"/></radialGradient>
  <linearGradient id="edge" x2="1" y2=".65"><stop stop-color="#33877d"/><stop offset=".55" stop-color="#14474d"/><stop offset="1" stop-color="#1a6570"/></linearGradient>
  <clipPath id="panel"><rect width="${w}" height="${h}" rx="25"/></clipPath>
</defs>
<g clip-path="url(#panel)" font-family="'Segoe UI', 'Helvetica Neue', Arial, sans-serif">
  <rect width="100%" height="100%" fill="url(#base)"/>
  <rect width="100%" height="100%" fill="url(#pool)"/>
  ${body}
</g>
<rect x="1" y="1" width="${w-2}" height="${h-2}" rx="24" stroke="url(#edge)" stroke-width="2" fill="none"/>
</svg>\n`
}

// Each level gets a lighter roof. Heights use a square-root scale so low
// activity days remain visible next to the tallest tower.
const roofs = ['#12645f','#20b696','#38e4b6','#77f9dc','#c9fff4']
const level = (count,max) => count ? Math.ceil(Math.sqrt(count / max)*4) : 0
function tower(count,max) {
  const i = level(count,max)
  const left = ['#073c3f','#0b7664','#07947e','#0caa8d','#12c4a8'][i]
  const right = ['#032d34','#075855','#056b64','#098176','#0c9187'][i]
  const h = count ? Math.round(11 + 86*Math.sqrt(count/max)) : 4
  const windows = []
  for (let depth = 7; depth < h-4; depth+=8) {
    windows.push(`<path d="M-10 ${depth+6}l7 2 M2 ${depth+8}l8 -4.5" stroke="#a9ffef" stroke-opacity=".4" stroke-width="1.5" stroke-dasharray="2 1.6"/>`)
  }
  return `<g id="b${count}" transform="translate(0 ${-h})">
  <path d="M-12.4 7.1l10.3 2.8v${h}l-10.3 -2.8Z" fill="${left}"/>
  <path d="M-2.1 9.9l12.4 -7.1v${h}l-12.4 7.1Z" fill="${right}"/>
  <path d="M0 0l10.3 2.8l-12.4 7.1l-10.3 -2.8Z" fill="${roofs[i]}" stroke="${count?'#acfff1':'#25877d'}" stroke-width=".6"/>
  ${windows.join('')}
  ${count?`<path d="M-2.1 10v${h-1}" stroke="#affff2" stroke-opacity=".55"/>`:''}
</g>`
}

function city(s, mobile) {
  const [w,h] = mobile ? [640,426] : [1000,348]
  const map = [...s.cells].sort((a,b)=>a.row+a.col-b.row-b.col)
  const blocks = [...new Set(map.map(c=>c.count))].map(n=>tower(n,s.max)).join('\n')
  const projection = mobile ? 'translate(105 223) scale(.86)' : 'translate(398 110) scale(.96 1)'
  const base = 'M0 0l596.25 161.65l-95.2 54.6l-596.25 -161.65Z'
  const grid = map.map(({col,row,count,date})=>{
    const x=num(11.25*col-13.6*row), y=num(3.05*col+7.8*row)
    const hint = count ? `<title>${date} · ${count}</title>` : ''
    return `<use x="${x}" y="${y}" xlink:href="#b${count}">${hint}</use>`
  }).join('\n')
  const peak = s.max ? `Peak of ${s.max} on ${s.peak}` : 'No activity yet'
  const words = mobile ? [
    caption(29,47,23,'CONTRIBUTION CITY'),
    label(26,119,70,fmt(s.total),'#a4ffdf',740),
    label(29,155,23,'contributions in 365 days','#c0e9e5'),
    label(610,81,24,s.active+' active days','#edfffa',650,'text-anchor="end"'),
    label(610,119,23,peak,'#b1e7db',500,'text-anchor="end"')
  ] : [
    caption(37,54,20,'CONTRIBUTION CITY'),
    label(34,134,77,fmt(s.total),'#a6ffdf',750),
    label(37,170,22,'contributions in 365 days','#c2e9e5'),
    label(37,224,24,s.active+' active days','#f0fffb',660),
    label(37,258,21,peak,'#acded7'),
    label(37,313,17,'Less','#a4d0c9'),
    ...roofs.map((c,i)=>`<rect x="${86+21*i}" y="299" width="16" height="16" rx="4" fill="${c}"/>`),
    label(198,313,17,'More','#a4d0c9')
  ]
  return panel(w,h,'Contribution city · @compiller25',
    `${fmt(s.total)} contributions on ${s.active} days in the 365 days to ${s.asOf}. ${peak}. Each tower is one active day.`,
    `<defs>
    ${blocks}
    <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".9" fill="#87edce" opacity=".15"/></pattern>
    <filter id="soft"><feGaussianBlur stdDeviation="7"/></filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#dots)"/>
  <g transform="${projection}">
    <path d="${base}" transform="translate(0 7)" fill="#001518" opacity=".69" filter="url(#soft)"/>
    <g filter="url(#soft)" fill="#40ffbf" opacity=".24">
      ${map.filter(c=>c.count).map(({col,row,count})=>`<ellipse cx="${num(11.25*col-13.6*row)}" cy="${num(3.05*col+7.8*row-6-86*Math.sqrt(count/s.max))}" rx="13" ry="8"/>`).join('')}
    </g>
    <path d="${base}" fill="#062b31" stroke="#22776d" stroke-width="1"/>
    ${grid}
  </g>
  ${words.join('\n  ')}`, true)
}

const icons = [
  'M4 19V5a3 3 0 0 1 3-3h13v20H7a3 3 0 0 1 0-6h13M9 7h6',
  'M12 2l3.1 6.4 7 1-5.1 5 1.2 7L12 18l-6.2 3.4 1.2-7-5.1-5 7-1Z',
  'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 4a3.5 3.5 0 0 1 0 7m1 4a5 5 0 0 1 5 5v1',
  'M13 2L3 14h8l-1 8 11-13h-9Z'
]

function signal(s,mobile) {
  const [w,h,pad] = mobile ? [640,592,26] : [1000,508,36]
  const tiles = [
    ['Public repos',fmt(s.repos),'#5fbaff'],['Stars earned',fmt(s.stars),'#ffca74'],
    ['Followers',fmt(s.followers),'#c5a2ff'],['Best streak',s.best+'d','#55f6ca']
  ]
  const cols = mobile?2:4, gap=14, cw=(w-pad*2-(cols-1)*gap)/cols
  const cards = tiles.map(([name,value,c],i)=>{
    const x=pad+(i%cols)*(cw+gap), y=78+Math.floor(i/cols)*116
    return `<g transform="translate(${x} ${y})">
    <rect x="1" y="1" width="${cw-2}" height="101" rx="17" fill="#05131f" fill-opacity=".75" stroke="${c}" stroke-opacity=".33" stroke-width="1.5"/>
    <path d="${icons[i]}" transform="translate(${cw-45} 20)" stroke="${c}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    ${label(18,35,mobile?23:20,name,'#ccdee5',550)}
    ${label(17,83,42,value,c,730)}
  </g>`
  }).join('\n  ')
  const bottom = h-(mobile?144:167), top = bottom-89
  const dx=(w-2*pad)/53, dy=mobile?10:14
  const high = Math.max(...s.weeks), step = Math.max(1,Math.ceil(high/2))
  const points = s.weeks.map((n,i)=>[num(pad+(i+.5)*dx),num(bottom-(bottom-top)*n/(2*step))])
  const peakIndex=s.weeks.indexOf(high)
  const peak = points[peakIndex]
  let line = 'M'+points[0].join(' ')
  for (let i=1;i<points.length;i++){
    const [x,y]=points[i], [prevX,prevY]=points[i-1], half=num((x+prevX)/2)
    line+=` C${half} ${prevY} ${half} ${y} ${x} ${y}`
  }
  const dates = s.cells.filter(c=>(c.date.endsWith('-01') || (c===s.cells[0] && Number(c.date.slice(-2))<=7)) && c.col<=50)
    .filter((c,i)=>!mobile || i%2===0).map(c=>{
      const month = new Date(c.date).toLocaleDateString('en-US',{month:'short',timeZone:'UTC'})
      return label(points[Math.max(c.col,1)][0],bottom+28,mobile?20:17,month,'#a0c1cf',500,'text-anchor="middle"')
    })
  const heat=s.cells.map(({date,count,col,row})=>{
    const size=dy-2, x=num(points[col][0]-size/2), y=bottom+43+dy*row
    const color=count ? roofs[level(count,s.max)] : '#123441'
    return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${mobile?1.7:2.5}" fill="${color}"/>`
  })
  return panel(w,h,'Profile signal · '+s.asOf,
    tiles.map(([k,v])=>k+' '+v).join(', ')+'. Weekly contributions and daily heatmap for the past 365 days.',
    `<defs>
    <linearGradient id="wash" x2="0" y2="1"><stop stop-color="#1adde3" stop-opacity=".45"/><stop offset="1" stop-color="#12afd2" stop-opacity=".04"/></linearGradient>
    <filter id="glow" x="-15%" y="-40%" width="130%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
  <path d="M0 12H9L15 0L23 25L30 12H40" transform="translate(${pad} 29)" stroke="#5af1cd" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  ${label(pad+54,53,mobile?33:32,'Profile signal','#eefffb',700)}
  ${label(w-pad,50,mobile?21:18,s.asOf,'#a7cbd4',500,`font-family="${mono}" text-anchor="end"`)}
  ${cards}
  ${label(pad,top-20,mobile?22:19,'Weekly contributions','#cfedf0',600)}
  ${label(w-pad,top-20,mobile?21:18,'Peak week · '+fmt(high),'#6ce5f7',550,'text-anchor="end"')}
  ${[top,(top+bottom)/2,bottom].map(y=>`<path d="M${pad} ${y}H${w-pad}" stroke="#3d7680" stroke-dasharray="3 6" opacity=".6"/>`).join('\n  ')}
  <path d="${line}V${bottom}H${points[0][0]}Z" fill="url(#wash)"/>
  <path d="${line}" fill="none" stroke="#00dbe7" stroke-width="5" filter="url(#glow)" opacity=".68"/>
  <path d="${line}" fill="none" stroke="#50edff" stroke-width="3" stroke-linecap="round"/>
  ${high?`<circle cx="${peak[0]}" cy="${peak[1]}" r="5" fill="#063549" stroke="#9efffa" stroke-width="3"/>`:''}
  ${dates.join('\n  ')}
  ${heat.join('\n  ')}`)
}

const data = summarize(await publicProfile('compiller25'))
for (const mobile of [false,true]) {
  for (const chart of [city,signal]) {
    const file = chart.name+(mobile?'-mobile':'')+'.svg'
    await writeFile(new URL('../assets/'+file,import.meta.url),chart(data,mobile))
  }
}
