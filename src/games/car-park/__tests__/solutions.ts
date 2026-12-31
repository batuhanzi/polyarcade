/** One drive without a hit for each level, found by solve.ts. See drive.ts for the letters. */
export const SOLUTIONS: readonly string[] = [
  'dddadadadaaddaaadaaddadaada', // 1 First Space
  'dddadadadaaddabebbedadbef', // 2 Turn In
  'ddedcddaaddaaabebbebede', // 3 Other Side
  'fddddadaacfccddccfaadaadacfcffacfdaaadadaebbfb', // 4 Round the Corner
  'dddadadadaaddeeaeaaaaaeba', // 5 At an Angle
  'eeeeebafaffcaacbaeebebe', // 6 Little Car
  'dedaffccdadbbebbebedadaccddafcffacadabbeabdebdaaaafc', // 7 Slalom
  'dddadadadaaddaaadaaddadbbbeedbeebebaebaaaddcccfcfb', // 8 Behind the Wall
  'iggighaaggaa', // 9 Reverse In
  'dfdbejgichgfiiifaeegiideeedbddaaccecfdafafaaaafcdaafcaffccddadffc', // 10 Full House
  'dddadadadaaddaafccfcddebaae', // 11 Side Street
  'dddadadafabddaaadaaddadaadaadebaebdebfbf', // 12 Barrier
  'dddadadadaaddaaadaadfcfbfacdfcf', // 13 Pillars
  'dddadadadaaddaacfcddbeaaadccffbcffcfbfacafcccdddacdhbdebbebeb', // 14 U-Turn
  'iggaghbhbddfffcfcefcaafffaa', // 15 Back Out
  'dddadadadaadadaadadcfadaaeeabehgigiicibciag', // 16 Back to the Fence
  'dedbebedaeabcffefeaacaafccfdadadaaddbeg', // 17 Roundabout
  'dfdaeddaadffaaacfcaae', // 18 Slanted Street
  'dddadadafabddaadaaaeebbddaeabbdiffccfdccffafcbfadbbebe', // 19 Two Barriers
  'dedbebeeafeebaddiccfcfcbffaebebhggichiciicabh', // 20 Market Day
  'dddadadadaaddaafccfcdeedejhgica', // 21 Kerbside
  'ffddadadaafaeadbadadadaeehggiiciicbgcgba', // 22 Reverse Row
  'dddadadaebbeeebfbbhgcici', // 23 Delivery Van
  'defdcddaaaddacaffacfcadccdaadadaadafaddaaacfcefafccafcaeeeieeea', // 24 Narrow Lane
  'dffadcffadaadafaadaafadaadaddeejeb', // 25 First Crossing
  'dddadadafabddabheddadcdadaaadadaafaddbeebfb', // 26 Zebra Crossing
  'dddadadadaaddaaaaaaaddaadaaabeebdadbbdbed', // 27 Cold Morning
  'dddadadadadaafadaaadffcfaebdeababhgiigh', // 28 Van at the Kerb
  'ddeeeafacfaaaaddaebaffbcccghhhabhbggcb', // 29 Slanted Reverse
  'dddadadafabddaaadaaddadaaddfdbehhbgiagffdadfcafddcacfccdadaeb', // 30 Barrier Run
  'dddadadafabddccadaddaaadaeabdbdbdfcfjbefecbhgi', // 31 School Street
  'dddadadadaaddaaadaaddadaaddddabbeadbeebeaaabbebbdddaaaaebdadcfbfcgghhhbhagahba', // 32 Pillar Garage
  'eeedbhhedfdafddaaeadbbbaebbddadaadadaffchcffbf', // 33 Main Road
  'dedeaeeaaadeabdffccfigghhbbhhhbbhhbhaiaa', // 34 Loading Bay
  'dddadadadaaddbadaadaeadaadabbeedaadeaeifccfbffec', // 35 Frozen Corner
  'effdaadadaadafcefheecbbhgg', // 36 Small Gap
  'dddadadadaaddaaadaaddadaadaadaadadbeddccfccccfccffccdfcbfacfdaaadaeaeadadadbabbeebebabebeaebbdaaeaeeafaaaadadaadcdeabebggiiiccgccihheddajii', // 37 Zigzag
  'dddadadafabddaadbgeddcdaadbbeeacdadacdadaadaeafcbddac', // 38 Rush Hour
  'dfdddaaafffgbbdfddaaccecadadcfaadaadadaadadcfafcfaaddccadaaffacfighhbhhbhiaga', // 39 Hotel Garage
  'deeafabeadfaadaadadadaccdaaddaiiceebeeebaadaaddebabbfbedbebhgiiiiiicbiiiiage', // 40 Shopping Centre
  'dddadadadaaddaaadadbeadcaadbdcfeficggghahhbhbagac', // 41 No Mistakes
  'dedfaddadaejdddadddeaadaddbacdadadeadcficbee', // 42 On the Hook
  'dddadadadaddaaaaaaadcaaddaafdbbeeeeeeeefdbaf', // 43 Black Ice
  'dddadadadaaddaaadadadacffbfjeefbbbgiiibhbdffee', // 44 Tight Kerb
  'ddddaaeebbddadbebbbdbdeacfcfcfcfcfiighdfffccffcafadafcdcdbeeebebeebbebeebhdeecfcffccjhhhbhjffffaaaddaadc', // 45 Van Maze
  'dddaadfabaffeadfbaccffadcdfdaaafdaadadaadaacfafdacecdfacfaadfhadfddfde', // 46 Trailer Turn
  'fdeedaaafdffaadbbbaaddaccd', // 47 Gap in the Traffic
  'dddadadadaaaaccfbffadebeeaeeacfdbbbebbbedeijhhgiahaiggcciiciiaagghcgaha', // 48 Frozen Garage
  'dddddddbbbdaaaeadaadadaaeffhfcfcccfdcdffadgfdfcicighheiacigaghaiihigggggghabbhhbibig', // 49 Quick Barriers
  'igiighhhghhhhbgicicideegiiiaicgcigghbhahhb', // 50 Trailer Backwards
  'efddaadadaaddbbdfceiighhhhabbgg', // 51 Sardines
  'ddddebbebbeeabaeaaaddbbdfabdaaadadaffacfceheebeeebebbbhgiiiiiicjeegiiicicicciihggbdffdbgiigg', // 52 Airport
  'dddadadafabdfeaaaaaaeffaaaadadadaadaddcceaaeehgiicicahhejffe', // 53 Icy School Run
  'dedfaeeabdbbfaedaabbdaebdfaafceidfcefcefaafdcaedbdacffabdadfcbdafcdb', // 54 Trailer Yard
  'dddadadadadaaaddadaeaaaddadcffgghhhbhbhhbbdffjhhahhaaigegi', // 55 Van in Reverse
  'dddadadadaaddaaadaaddadaaddddcfeaccffcaccdccafdifadcdeaafcfcjhhhbhhahgga', // 56 Dead End
  'dddadadafaabdaaaaaeegadeddcfaeddadcfaacabbaebabebggiiiibciagjf', // 57 Frozen Barrier
  'fffcfafaedaaddaabeaeebebebdighhhhbhghgcgiaicggciiiiiicghhh', // 58 Trailer to the Dock
  'dfdddadaaadfbaadaeaeafcacfcdccecfaadaadficffadddfccaaaebeadeaaadadbbbeadaeedfffgdccffighhhhbbbghbhaghjiiicifjeeeb', // 59 City Centre
  'dfdddadaaadabddadadffgjhhjfffcffccfccddcdaccccefdaaeefaabebbebeabdaadadadaadaedadadbadffihgghhbhahbagg', // 60 Last Space
];
