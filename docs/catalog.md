# 可用资源目录（自动生成，勿手改）

由 `node tools/catalog.mjs > docs/catalog.md` 生成。

## 布景 set

### `platform_night` 冬夜小站

下雪的小镇火车站台，夜。一盏路灯、一张长椅、站牌"雾溪"。背景轨道可有列车进站（cue: train）。

- 活动范围：x -3.4..3，z -1.7..1（x 向右，z 朝观众；单位米）
- 站位标记 marks：`center`[0,-0.1]、`left`[-1.5,-0.15]、`right`[1.7,-0.2]、`far_left`[-2.8,-0.2]、`far_right`[2.8,-0.1]、`off_left`[-4.5,-0.18]、`off_right`[4.7,-0.1]、`front`[0.2,0.75]、`back`[0.3,-1.5]、`bench`[0.72,-0.44]、`bench_left`[0.2,-0.44]、`bench_right`[1.05,-0.44]、`lamp`[1.5,-0.55]、`sign`[-2.6,-1]、`edge`[0.2,0.95]、`door`[-1.25,-1.75]
- 可坐 seats：`bench`（座位点：`bench`、`bench_left`、`bench_right`）
- 台面 surfaces（put_down 的 on / 道具初始 on）：`bench`、`ground`
- 可注视的景物 looks：`sky`、`tracks`、`far_left`、`far_right`、`clock`、`train`
- 舞台提示 cues：`train`——背景轨道上一列火车自右向左进站，约 9 秒停稳，之后车门打开，暖光洒在站台上；`train_leave`——（列车停稳后）车门关闭，列车向左驶离，约 9 秒出画
- 门洞 portals（exit 的 to：走进去并淡出）：`train_door`——停稳的列车车门（上车）

### `bus_stop_rain` 雨夜公交站

初夏夜的小雨，城市小街的人行道公交站：站牌、一盏路灯、窄窄的候车亭顶棚和一张短长椅；地面湿亮有水洼。马路在背景一侧，对面是暖橙色的咖啡馆和粉色的花店。公交车从右边来（cue: bus），停稳后前门正对 door 标记；bus_leave 让它关门向左开走；rain_stop 让雨渐停。

- 活动范围：x -3.4..3.2，z -1.8..1（x 向右，z 朝观众；单位米）
- 站位标记 marks：`center`[-0.3,-0.1]、`left`[-1.6,-0.15]、`right`[1.75,0.2]、`far_left`[-2.8,-0.2]、`far_right`[2.9,-0.1]、`off_left`[-4.7,-0.2]、`off_right`[4.9,-0.1]、`front`[0,0.75]、`back`[-0.95,-1.45]、`shelter`[1,-0.52]、`shelter_left`[0.45,-0.6]、`shelter_right`[1.62,-0.5]、`bench`[1.55,-0.74]、`bench_left`[1.2,-0.74]、`bench_right`[1.9,-0.74]、`sign`[-1.3,-0.6]、`lamp`[-0.1,-1]、`curb`[-0.72,-1.72]、`door`[-1.05,-1.75]、`puddle`[-2.3,0.4]
- 可坐 seats：`bench`（座位点：`bench`、`bench_left`、`bench_right`）
- 台面 surfaces（put_down 的 on / 道具初始 on）：`bench`、`ground`
- 可注视的景物 looks：`sky`、`road_left`、`road_right`、`shop`、`cafe`、`sign`、`bus`、`lamp`、`puddle`、`far_left`、`far_right`
- 舞台提示 cues：`bus`——一辆公交车从右侧沿背景马路驶来，车头灯扫过雨丝，约 6 秒停稳，随后前门正对 door 标记打开，车内暖光洒到人行道上；`bus_leave`——公交车关门，向左驶离，约 5 秒出画（需先触发 bus，否则无效）；`rain_stop`——雨在约 6 秒内渐停，云开见月；地面仍然湿亮，檐口还在滴水
- 门洞 portals（exit 的 to：走进去并淡出）：`bus_door`——停稳的公交车前门（上车）

### `living_room` 夜里的小客厅

普通人家的小客厅，夜。左侧是入户门（从 off_left 经 door 进来），后墙一扇带窗帘的窗、挂钟和相框；中间偏右一张面向观众的两人沙发，前面是矮茶几，右边是边柜和落地灯。灯光：剧本顶层 "light": 0 表示关着灯开场（月光冷蓝 + 门缝一线暖光），{"light": 1, "dur": 0.15} 开灯。躲到沙发后面：走到 behind_sofa 再做 duck；台面有 table / cabinet / sofa。

- 活动范围：x -2.75..3.15，z -1.7..1（x 向右，z 朝观众；单位米）
- 站位标记 marks：`center`[-0.3,-0.05]、`left`[-1.35,-0.1]、`right`[1.95,0.74]、`far_left`[-2.2,0.2]、`far_right`[2.95,0.45]、`off_left`[-4,-0.4]、`off_right`[5,0.4]、`front`[0.2,0.86]、`back`[-0.35,-1.5]、`door`[-2.1,-0.4]、`window`[-0.78,-1.4]、`sofa`[1.13,-0.27]、`sofa_left`[0.77,-0.27]、`sofa_right`[1.48,-0.27]、`behind_sofa`[1,-1.45]、`around_sofa`[-0.08,-1.12]、`table`[0.38,0.34]、`table_right`[1.82,0.34]、`table_front`[1.1,0.95]、`cabinet`[2.14,-0.2]、`lamp`[2.74,-0.18]
- 可坐 seats：`sofa`（座位点：`sofa_left`、`sofa_right`）
- 台面 surfaces（put_down 的 on / 道具初始 on）：`table`、`cabinet`、`sofa`、`ground`
- 可注视的景物 looks：`window`、`door`、`clock`、`lamp`、`ceiling`、`table`、`sofa`、`behind_sofa`、`cabinet`、`moon`、`far_left`、`far_right`
- 舞台提示 cues：`door_light`——玄关灯亮：左侧门洞里亮起来，一片暖光洒进客厅地板（约 0.3 秒亮起并保持）；`door_dark`——玄关灯灭（约 0.4 秒；之后可再次 door_light）；`clock`——挂钟整点报时（默认九点，剧本 env.clockHour 可改）：分针跳到 12，响三声，钟身轻颤、两侧荡出声波纹（约 4.5 秒）
- 门洞 portals（exit 的 to：走进去并淡出）：`front_door`——入户门（出门去玄关）
- 灯光：env.lightK 即室内灯亮度：0 = 关灯（冷蓝月光从窗来，演员是带冷色轮廓的剪影但脸可读），1 = 开灯（吊灯 + 落地灯的暖黄光）。剧本顶层 "light": 0 设初值；用 {"light": 0|1, "dur": 0.15} 开关灯。

### `study_night` 深夜的旧书房

父亲留下的旧书房，雨夜。后墙左半是顶天立地的书架（壁龛里挂着父亲的画像），右半是一扇高窗（雨痕、树影、冷光把窗格投在地板上），最右是通往走廊的房门。舞台中左是一张老书桌，桌上的绿罩黄铜台灯是唯一的室内光源，桌后一把高背椅（chair），右前角一把扶手椅（armchair）。房门平时关着：有人从门进来，先触发 cue door_open（走廊冷光洒进来），再让他从 off_right enter 到 door——站在 door 的人是逆光剪影；从门离开用 exit 到 door。cue lightning 是一次闪电。light 0..1 调台灯亮度（0 = 熄灯，只剩窗光）。翻书桌上的东西站在 desk（桌后、面向观众），和他对峙的人站 desk_side。

- 活动范围：x -3.2..3.15，z -1.75..1（x 向右，z 朝观众；单位米）
- 站位标记 marks：`center`[0.4,-0.2]、`left`[-1.5,0.42]、`right`[1.3,-0.3]、`far_left`[-2.7,-0.25]、`far_right`[2.45,-0.45]、`off_left`[-5.4,0.3]、`off_right`[3,-3.3]、`front`[0.2,0.8]、`back`[0.35,-1.5]、`desk`[-1.1,-1]、`desk_front`[-0.95,0.3]、`desk_side`[0.12,-0.62]、`chair`[-1.6,-0.99]、`door`[2.72,-1.72]、`window`[1.2,-1.55]、`shelf`[-2.75,-1.55]、`armchair`[2.99,1.34]、`rug`[0.6,0.35]
- 可坐 seats：`chair`（座位点：`chair`）；`armchair`（座位点：`armchair`）
- 台面 surfaces（put_down 的 on / 道具初始 on）：`desk`、`shelf`、`ground`
- 可注视的景物 looks：`window`、`door`、`lamp`、`shelf`、`desk`、`ceiling`、`portrait`、`chair`、`armchair`、`floor`、`hall`
- 舞台提示 cues：`lightning`——一次闪电：约 0.15 秒强冷光从窗外照亮全屋，随后 0.4 秒余辉；地板上的窗格影子瞬间变硬；`door_open`——房门（右后）向走廊里打开：约 0.4 秒内走廊的冷光洒进来并一直保持，地板上多一道斜长的光；未触发时门关着、门口很暗
- 门洞 portals（exit 的 to：走进去并淡出）：`door`——房门（走出书房，进走廊）

## 角色造型 look

- `xiaoman` 小满：二十岁上下的女孩：米色大衣、红围巾、短发（自带个性 `earnest`）
- `laozhou` 老周：六十岁上下的父亲：橄榄绿棉衣、鸭舌帽、灰胡子（自带个性 `steady`）
- `ashu` 阿树：二十二岁的腼腆男生：高高瘦瘦、圆框眼镜、乱蓬蓬的短发、藏青连帽外套配卡其裤（自带个性 `shy`）
- `xiaohe` 小禾：二十二岁的女孩：栗色长发披肩、薄荷绿开衫配粉色长裙，温柔爱笑（自带个性 `bright`）
- `daliu` 大刘：四十岁的胖大叔：圆肚子、发际线靠后、蓝白条纹家居服配拖鞋，乐呵呵的（自带个性 `jolly`）
- `amei` 阿梅：四十岁的利落阿姨：烫卷的短发、细挑的眉、墨绿开衫卷着袖子、系珊瑚红围裙（自带个性 `brisk`）
- `alan` 阿岚：三十岁的干练姐姐：黑发束成一束搭在左肩前、深青灰长风衣系腰带、浅色高领，冷静利落（自带个性 `cool`）
- `xiaobei` 小北：二十七岁的弟弟：头发乱、有胡茬、牛仔外套敞着怀、里面铁锈红T恤，吊儿郎当（自带个性 `slouch`）
- `nainai` 奶奶：七十多岁的小个子奶奶：银白发髻、枣红棉袄、肩上披着灰紫色披肩，慈祥（自带个性 `gentle`）
- `dou` 豆豆：八岁的小男孩：锅盖头、大眼睛、明黄色连帽外套、蓝短裤、红靴子，蹦蹦跳跳（自带个性 `child`）

## 个性 persona

每个造型自带一种个性（体态、习惯手位、闲时小动作、听人说话时的反应快慢）。cast 条目可以写 `"persona": "名字"` 换一种（同一个造型演不同性子的人）；不写就用造型自带的。个性不改变任何台词和动作的时间。

- `plain`：没有个性层：中性站姿，手自然下垂
- `steady`：沉稳寡言的长辈：微驼、背着手、反应慢半拍、点头少而重
- `gentle`：慈祥的老人：驼背、两手叠在身前、慢慢晃、爱点头
- `shy`：腼腆怕生：含胸耸肩、头略低、一只手握着另一条胳膊、看人一眼就躲开
- `bright`：开朗爱笑：挺胸、头微歪、手背在身后、反应快
- `earnest`：认真、心里有事：微微前倾、手垂着、看人很快
- `jolly`：乐呵呵的胖大叔：身子后仰、手搭在肚子上、动作幅度大
- `brisk`：利落的急性子：挺直、叉腰、反应最快
- `cool`：冷静、有距离感：挺直、抱着胳膊、几乎不动、主要用眼睛看人
- `slouch`：吊儿郎当：塌腰、胯往前送、歪头、两手插兜、东张西望
- `child`：小孩：仰头看大人、站不住、踮脚、反应最快

## 道具 type

`envelope`信封、`ticket`车票、`letter`信纸、`photo`照片、`suitcase`行李箱、`umbrella`伞、`flower`花、`gift`礼物盒、`cup`杯子、`phone`手机、`book`书、`key`钥匙、`cake`蛋糕、`bag`包、`lantern`灯笼、`casket`木盒（容器，可 open / 从里面 take_out）、`rolling_pin`擀面杖、`box`纸箱

道具自身的状态（props 条目的 `state` 给初值；`{"prop_state": id, "set": {…}, "dur": 秒}` 让它渐变）：
- `flower`：`wilt` 蔫的程度 0..1（0 挺立，1 花头耷拉、花瓣收拢发暗）

## 动作 act

`wait`、`look`、`avoid`、`feel`、`say`、`walk`、`enter`、`exit`、`step`、`turn`、`sit`、`stand`、`gesture`、`hide`、`pocket`、`take_out`、`show`、`offer`、`take`、`give`、`put_down`、`pick_up`、`inspect`、`open`、`close`、`hold_over`、`drop`、`touch`、`release`、`hug`

## 手势 gesture.name

`nod`、`shake`、`tilt`、`sigh`、`deep_breath`、`shrug`、`bow`、`wave`、`point`、`point_self`、`rub_hands`、`breathe_on_hands`、`scratch_head`、`hand_on_chest`、`cover_mouth`、`wipe_eye`、`facepalm`、`think`、`clench`、`shiver`、`laugh`、`chuckle`、`startle`、`lean_in`、`lean_back`、`peek`、`look_around`、`check_watch`、`cross_arms`、`hands_on_hips`、`hands_behind`、`hands_in_pockets`、`relax`、`hang_head`、`straighten`、`slump`、`puff_chest`、`clap`、`jump`、`cheer`、`stomp`、`beckon`、`stop_hand`、`hide_face`、`clutch`、`hug_self`、`fidget`、`crouch`、`rise`、`yawn`、`stretch`、`drink`、`eat`、`sneeze`、`raise`、`lower`、`swing`、`cover_head`、`duck`、`peek_over`、`pop_up`、`demand`、`listen`、`freeze`、`tremble`

## 情绪 emo

`calm`、`wait`、`happy`、`warm`、`sad`、`worry`、`guilty`、`tense`、`angry`、`surprise`、`curious`、`suspicious`、`realize`、`hurt`、`moved`、`resigned`、`fear`、`nervous`、`shy`、`embarrassed`、`proud`、`smug`、`playful`、`bored`、`tired`、`determined`、`stern`、`confused`、`disgust`、`relief`、`love`、`cold`、`pleading`

