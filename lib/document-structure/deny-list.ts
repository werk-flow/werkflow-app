// Names the structure probe never shows, even when the word is also on the
// allow-list: common German family names and first names, and place names
// that are also ordinary words. Sorted (de collation).

export const DENY_LIST_ENTRIES: readonly string[] = `
Aachen Achim Adam Ahmet Ahrens Albers Albrecht Alexander Ali Andreas Andresen Angelika Anja Anke
Anna Anna-Lena Annette Antje Arndt Arnold Augsburg August Axel Aydin Ayşe Bach Baden Bader Baier
Bamberg Barbara Bärbel Barth Bartsch Bauer Baum Baumann Bayer Bayreuth Beck Becker Beckmann Behrens
Ben Benjamin Berg Berger Bergmann Berlin Bernd Bernhard Bettina Beyer Bielefeld Bieler Birgit
Bischoff Bochum Bock Bodo Boehm Böhm Böhme Bonn Born Böttcher Bottrop Brand Brandl Brandt Brauer
Braun Braunschweig Bremen Bremer Brigitte Brinkmann Brühl Bruns Bühl Bühler Burkhardt Busch Busse
Can Carsten Carstensen Çelik Celle Chemnitz Christa Christian Christiane Christiansen Christina
Christine Christoph Claudia Cornelia Cottbus Daniel Daniela Darmstadt David Demir Denise Dennis
Detlef Diana Dick Dieter Dietmar Dietrich Dietz Dirk Dittrich Dominik Döring Doris Dörr Dortmund
Dreher Dresden Duisburg Düren Düsseldorf Ebert Eckert Edith Egon Ehlers Elena Elias Elisabeth Elke
Ella Emil Emilia Emma Emre Endres Engel Engelhardt Engels Erfurt Erich Erik Erika Erlangen Ernst
Erwin Essen Esslingen Eva Fabian Fatma Feldmann Felix Fiedler Fink Finn Fischer Fleischer Flensburg
Florian Frank Franke Frankfurt Franz Franziska Freiburg Frey Frieda Friedrich Fritsch Fritz Fröhlich
Fuchs Funk Fürth Gabriele Garbsen Gärtner Geiger Georg Gera Gerd Gerda Gerhard Gerlach Gisela Glaser
Göbel Görlitz Gotha Göttingen Graf Gregor Grimm Gross Groß Groth Gudrun Günter Günther Gütersloh
Haas Haase Hagen Hahn Halle Hamburg Hamm Hanau Hanna Hannah Hannelore Hannover Hans Hans-Peter
Hansen Harald Hartmann Hase Haupt Hauser Hecht Heidelberg Heidi Heike Heilbronn Hein Heinemann
Heinrich Heinz Heinze Helga Heller Helmut Hendrik Hennig Henning Henrik Herbert Hermann Hermes Herne
Herrmann Hertel Hess Heß Hesse Hildegard Hildesheim Hinrichs Hinz Hof Hoffmann Hoffmeister Hofmann
Hohmann Holger Hoppe Horn Horst Huber Hübner Hürth Huth Ilse Ina Inge Ingo Ingolstadt Ingrid Iris
Jaeger Jäger Jahn Jakob Jan Jana Jannik Jansen Jena Jens Jessica Joachim Johann Johanna Johannes
Jonas Jörg Josef Jost Julia Julian Jung Jürgen Jutta Kai Kaiser Karin Karl Karl-Heinz Karlsruhe
Karsten Kassel Katharina Kathrin Katja Katrin Kaufmann Kaya Kehl Keller Kempten Kern Kerstin Kessler
Keßler Kevin Kiel Kirchner Kirsch Klaus Klein Kluge Koblenz Koch Koehler Koenig Köhler Kolb Köln
König Konstanz Kopp Kowalski Kraemer Kraft Kramer Krämer Kraus Krause Krebs Krefeld Kremer Kristina
Kroll Krueger Krug Krüger Kühl Kuhlmann Kuhn Kühn Kühne Kunz Kunze Kurt Kurth Kurz Lahr Landau
Landshut Lang Lange Lara Lars Laura Lea Lehmann Leipzig Lena Lenz Leon Leonie Leverkusen Lindemann
Lindner Lingen Lisa Lohmann Lorenz Lorenzen Lothar Louis Lübeck Luca Ludwig Lukas Lutz Mack
Magdeburg Maier Maik Mainz Manfred Mann Mannheim Manuel Manuela Marburg Marc Marcel Marco Marcus
Maria Marie Marina Mario Marion Mark Markus Marl Marlene Marquardt Martens Martha Martin Martina
Marx Mathias Matthes Matthias Max Maximilian Mayer Mayr Mehmet Meier Melanie Menzel Mertens Merz
Meyer Mia Michael Michaela Michel Mike Mila Minden Moeller Moers Mohr Möller Monika Moritz Mueller
Müller München Münster Mustafa Nadine Nagel Neumann Neuss Nicole Nielsen Niklas Nils Nina Noah
Norbert Nowak Nürnberg Oberhausen Offenbach Olaf Oldenburg Ole Oliver Osnabrück Ott Otto Öztürk
Paderborn Pascal Passau Patrick Paul Peine Peter Peters Petersen Petra Pfeifer Pfeiffer Pforzheim
Philipp Pietsch Plauen Plön Pohl Popp Potsdam Raab Rainer Ralf Ralph Ratingen Rau Regensburg Regina
Reich Reimann Reinhard Reinhardt Renate Rene René Reuter Rheine Richter Riedel Rieger Ritter Robert
Roland Rolf Rösch Rose Rosemarie Rosenheim Rostock Roth Rothe Rudolf Ruth Saarbrücken Sabine Sabrina
Şahin Sander Sandra Sara Sarah Sascha Sauer Schaaf Schade Schaefer Schäfer Schaller Schenk Schilling
Schindler Schlegel Schmid Schmidt Schmitt Schmitz Schneider Scholz Schott Schreiber Schreiner
Schröder Schroeder Schröter Schubert Schuh Schuler Schulte Schulz Schulze Schumacher Schumann
Schuster Schütte Schütz Schwab Schwarz Schwerin Sebastian Seidel Seifert Seiler Siegen Sievers Silke
Simon Simone Sofia Solingen Sommer Sonja Sophie Specht Speyer Stade Stark Stefan Stefanie Steffen
Stein Stephan Stephanie Strauss Strauß Stumpf Stuttgart Susanne Sven Svenja Tanja Thiel Thiele
Thomas Thomsen Thorsten Till Tim Timo Tobias Tom Torsten Trier Tübingen Udo Ulm Ulrich Ulrike Unger
Ursula Ute Uwe Valentina Vanessa Vetter Vogel Vogler Vogt Voigt Volker Voss Voß Wagner Wald Walter
Walther Waltraud Weber Wegner Weiden Weil Weimar Weise Weiss Weiß Wendt Wenzel Werner Wiesbaden
Wiese Wilhelm Wilke Will Wille Willi Winkler Winter Wirth Wismar Wiśniewski Witt Witten Wolf Wolff
Wolfgang Wolfsburg Wolter Wolters Worms Wulf Wuppertal Würzburg Yilmaz Yvonne Zell Ziegler
Zimmermann Zwickau
`
  .split(/\s+/)
  .filter((entry) => entry !== '');
